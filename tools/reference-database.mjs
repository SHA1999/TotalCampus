// Describes the database from a real one: every migration runs in an empty cluster, which is then read
// and thrown away. The notes on tables and columns are the comments in the migrations.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import pg from 'pg'

const root = resolve(import.meta.dirname, '..')
const folder = join(root, 'packages/database/migrations')
// The part of the product a table belongs to, by the migration that made it.
const areas = [
  ['Schools, people and access', [1, 5, 19, 40, 41, 54, 58, 59, 62, 65, 68, 69, 70, 74, 82, 90]],
  ['CRM and leads', [3, 4, 6, 24, 25, 26, 27, 28, 47, 67, 71, 81, 87, 88, 89, 91]],
  ['Admissions', [22, 29, 30, 44, 45, 66, 79]],
  ['Students and classes', [7, 8, 9, 53, 55, 64, 72, 73, 77, 96]],
  ['Fees and accounting', [10, 20, 92]],
  ['Timetable and attendance', [11]],
  ['Exams', [12]],
  ['Staff and payroll', [13]],
  ['Purchasing, stock and shop', [14, 56]],
  ['Transport, hostel and notices', [15, 23, 60, 61, 63]],
  ['Family portal', [16]],
  ['Learning', [2, 17, 18, 51, 52, 57, 75, 85]],
  ['Messages and alerts', [21, 50, 76, 78, 80, 86]],
  ['Files', [42, 43]],
  ['Owner portal and running the service', [93, 94, 95, 110]],
]
// The first migration made tables for every app at once.
const first = {
  enquiries: 'CRM and leads',
  activity: 'CRM and leads',
  invoices: 'Fees and accounting',
  receipts: 'Fees and accounting',
  courses: 'Learning',
  enrolments: 'Learning',
  events: 'Messages and alerts',
}
const areaOf = (table, file) =>
  first[table] ??
  areas.find(([, numbers]) => numbers.includes(Number(file.slice(0, 3))))?.[0] ??
  // A migration that nobody has placed yet still shows, under its own name.
  file.slice(4, -4).replace(/_/g, ' ')

const freePort = () =>
  new Promise((done, fail) => {
    const server = createServer()
    server.on('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })

// Which migration made each table, and what the SQL says about it.
function notes() {
  const tables = {}
  const tidy = (lines) => lines.join(' ').replace(/\s+/g, ' ').trim()
  for (const file of readdirSync(folder)
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    let above = []
    let inside
    for (const line of readFileSync(join(folder, file), 'utf8').split('\n')) {
      const comment = /^\s*--\s?(.*)$/.exec(line)
      if (comment) {
        above.push(comment[1])
        continue
      }
      const made = /^\s*CREATE TABLE (?:IF NOT EXISTS )?campus\.(\w+)/i.exec(line)
      const renamed = /^\s*ALTER TABLE campus\.(\w+) RENAME TO (\w+)/i.exec(line)
      if (renamed) {
        tables[renamed[2]] = tables[renamed[1]]
        delete tables[renamed[1]]
      }
      const altered = /^\s*ALTER TABLE (?:ONLY )?campus\.(\w+)/i.exec(line)
      if (made) {
        tables[made[1]] = { file, note: tidy(above), columns: {} }
        inside = made[1]
      } else if (altered) inside = altered[1]
      const column = /^\s*(?:ALTER TABLE campus\.\w+\s+)?(?:ADD (?:COLUMN )?)?(\w+) \w/i.exec(line)
      const after = /--\s*(.*)$/.exec(line)?.[1]
      const said = tidy([...(made ? [] : above), after ?? ''])
      if (inside && column && said && tables[inside])
        tables[inside].columns[column[1].toLowerCase()] ??= said
      if (/;\s*(--.*)?$/.test(line)) inside = undefined
      above = []
    }
  }
  return tables
}

async function withDatabase(read) {
  const base = mkdtempSync(join(tmpdir(), 'campus-reference-'))
  const home = join(base, 'home')
  const env = { ...process.env, TC_HOME: home, TC_DB_PORT: String(await freePort()) }
  const run = (step) =>
    execFileSync(process.execPath, ['tools/database.mjs', step], { cwd: root, env, stdio: 'pipe' })
  try {
    run('start')
    const { port, database } = JSON.parse(readFileSync(join(home, 'api.json'), 'utf8'))
    const client = new pg.Client({
      host: '127.0.0.1',
      port,
      database,
      user: 'tc_owner',
      password: readFileSync(join(home, 'owner.key'), 'utf8').trim(),
    })
    await client.connect()
    try {
      return await read(async (query) => (await client.query(query)).rows)
    } finally {
      await client.end()
    }
  } finally {
    try {
      run('stop')
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
}

export async function describeDatabase() {
  const said = notes()
  return withDatabase(async (rows) => {
    const tables = {}
    for (const t of await rows(`
      SELECT c.relname AS name, c.relrowsecurity AND c.relforcerowsecurity AS protected
      FROM pg_class c WHERE c.relnamespace='campus'::regnamespace AND c.relkind IN ('r','p')
      ORDER BY 1`)) {
      const known = said[t.name]
      tables[t.name] = {
        name: t.name,
        area: known ? areaOf(t.name, known.file) : 'Other',
        note: known?.note ?? '',
        migration: known?.file ?? '',
        rowSecurity: t.protected,
        columns: [],
        primaryKey: [],
        unique: [],
        foreignKeys: [],
        checks: [],
        indexes: [],
        policies: [],
        grants: {},
      }
    }
    for (const c of await rows(`
      SELECT c.relname AS "table", a.attname AS name, format_type(a.atttypid,a.atttypmod) AS type,
        NOT a.attnotnull AS nullable, a.attgenerated<>'' AS generated,
        pg_get_expr(d.adbin,d.adrelid) AS "default"
      FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
      LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE c.relnamespace='campus'::regnamespace AND c.relkind IN ('r','p')
        AND a.attnum>0 AND NOT a.attisdropped
      ORDER BY c.relname,a.attnum`)) {
      const { table, ...column } = c
      if (!column.generated) delete column.generated
      if (column.default === null) delete column.default
      const note = said[table]?.columns[column.name]
      tables[table].columns.push(note ? { ...column, note } : column)
    }
    for (const k of await rows(`
      SELECT c.relname AS "table", k.conname AS name, k.contype AS kind,
        pg_get_constraintdef(k.oid) AS definition, f.relname AS target, k.confdeltype AS removal,
        ARRAY(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY u(n,i)
          JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=u.n ORDER BY u.i) AS columns,
        ARRAY(SELECT a.attname::text FROM unnest(k.confkey) WITH ORDINALITY u(n,i)
          JOIN pg_attribute a ON a.attrelid=k.confrelid AND a.attnum=u.n ORDER BY u.i) AS targets
      FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid LEFT JOIN pg_class f ON f.oid=k.confrelid
      WHERE c.relnamespace='campus'::regnamespace AND c.relkind IN ('r','p') ORDER BY c.relname,k.conname`)) {
      const table = tables[k.table]
      if (k.kind === 'p') table.primaryKey = k.columns
      if (k.kind === 'u') table.unique.push(k.columns)
      if (k.kind === 'c') table.checks.push(k.definition.replace(/^CHECK /, ''))
      if (k.kind === 'f')
        table.foreignKeys.push({
          columns: k.columns,
          table: k.target,
          targets: k.targets,
          ...(k.removal === 'c' ? { onDelete: 'cascade' } : {}),
          ...(k.removal === 'n' ? { onDelete: 'set null' } : {}),
        })
    }
    for (const i of await rows(`
      SELECT c.relname AS "table", pg_get_indexdef(i.indexrelid) AS definition
      FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid
      WHERE c.relnamespace='campus'::regnamespace AND c.relkind IN ('r','p')
        AND NOT EXISTS(SELECT FROM pg_constraint k WHERE k.conindid=i.indexrelid AND k.contype IN ('p','u'))
      ORDER BY 1,2`))
      tables[i.table].indexes.push(i.definition.replace(/ ON campus\.\w+ USING/, ' using'))
    for (const p of await rows(`
      SELECT tablename AS "table", policyname AS name, cmd AS command, qual AS sees, with_check AS writes
      FROM pg_policies WHERE schemaname='campus' ORDER BY 1,2`)) {
      const { table, ...policy } = p
      if (tables[table]) tables[table].policies.push(policy)
    }
    for (const g of await rows(`
      SELECT c.relname AS "table", r.rolname AS role, p.right
      FROM pg_class c CROSS JOIN pg_roles r CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE')) p("right")
      WHERE c.relnamespace='campus'::regnamespace AND c.relkind IN ('r','p')
        AND r.rolname IN ('campus_api','campus_worker')
        AND CASE WHEN p.right='DELETE' THEN has_table_privilege(r.oid,c.oid,'DELETE')
          ELSE has_any_column_privilege(r.oid,c.oid,p.right) END
      ORDER BY 1,2,3`))
      (tables[g.table].grants[g.role] ??= []).push(g.right)
    const list = Object.values(tables)
    const order = [...areas.map(([name]) => name), ...new Set(list.map((t) => t.area))]
    return {
      migrations: readdirSync(folder)
        .filter((name) => name.endsWith('.sql'))
        .sort(),
      areas: [...new Set(order)].filter((name) => list.some((t) => t.area === name)),
      tables: list,
    }
  })
}
