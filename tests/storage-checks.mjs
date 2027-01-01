import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { readAll } from '../packages/storage/dist/index.js'

// Runs after the other checks, over the files they left. The provider comes from the environment.
export async function storageTests({
  t,
  call,
  read,
  a,
  b,
  url,
  worker,
  api,
  processEvents,
  scoped,
  sql,
}) {
  // Loaded here because the server packages read TC_HOME when they load.
  const { connectStorage, saveObject } = await import('../packages/domain/dist/index.js')
  const store = await connectStorage()
  const owner = new pg.Client({
    host: '127.0.0.1',
    port: Number(process.env.TC_DB_PORT),
    database: 'postgres',
    user: 'tc_owner',
    password: readFileSync(join(process.env.TC_HOME, 'owner.key'), 'utf8').trim(),
  })
  await owner.connect()
  const tool = (cmd) =>
    execFileSync(process.execPath, ['tools/storage.mjs', cmd], { encoding: 'utf8' })
  const keys = async () => {
    const found = []
    for (const school of ['maple/', 'cedar/'])
      for await (const item of store.list(school)) found.push(item.key)
    return found.sort()
  }
  const rows = async (text, values) => (await owner.query(text, values)).rows
  const tables = ['media', 'learning_file_parts', 'onboarding_documents']
  const attach = async (token, name, body) => {
    const lead = (await read(token)).enquiries[0].id
    const saved = await call('crm', token, {
      action: 'upload',
      lead,
      call_id: null,
      filename: name,
      kind: 'text/plain',
      base64: Buffer.from(body).toString('base64'),
    })
    assert.equal(saved.status, 201, JSON.stringify(saved.data))
    return saved.data.id
  }
  const open = async (token, id) =>
    Buffer.from((await call('media/' + id, token)).data.base64, 'base64').toString()
  try {
    await t.test('Every file is an encrypted object and none is in PostgreSQL', async () => {
      const id = await attach(a, 'Plan.txt', 'A plan for the visit')
      await attach(b, 'Plan.txt', 'Another plan')
      for (const table of tables) {
        const [n] = await rows(
          `SELECT count(*)::int AS files,count(payload)::int AS inside FROM campus.${table}`,
        )
        assert.ok(n.files > 0, table)
        assert.equal(n.inside, 0, table)
      }
      const [{ object_key: key }] = await rows('SELECT object_key FROM campus.media WHERE id=$1', [
        id,
      ])
      assert.ok(key.startsWith(`maple/crm/${id}/`))
      assert.ok(!(await readAll(await store.download(key))).includes('A plan for the visit'))
      assert.equal(await open(a, id), 'A plan for the visit')
      assert.equal((await call('media/' + id, b)).status, 404)
      // A row cannot point at another school's object, even for the database owner.
      const [other] = await rows(
        `SELECT object_key FROM campus.media WHERE school_id='cedar' LIMIT 1`,
      )
      await assert.rejects(
        owner.query('UPDATE campus.media SET object_key=$1 WHERE id=$2', [other.object_key, id]),
        { code: '23514' },
      )
    })
    await t.test('The move copies old database files, checks them and clears them', async () => {
      const before = []
      for (const table of tables) {
        const [row] =
          await rows(`SELECT object_key FROM campus.${table} WHERE object_key IS NOT NULL
          ORDER BY (school_id='maple') DESC LIMIT 1`)
        const bytes = await readAll(await store.download(row.object_key))
        await owner.query(
          `UPDATE campus.${table} SET payload=$1,object_key=NULL WHERE object_key=$2`,
          [bytes, row.object_key],
        )
        before.push(bytes)
      }
      const id = (await rows('SELECT id,school_id FROM campus.media WHERE payload IS NOT NULL'))[0]
      const token = id.school_id === 'maple' ? a : b
      const served = await open(token, id.id)
      assert.ok(served.length)
      assert.match(tool('move'), /Moved 3 stored files/)
      assert.match(tool('move'), /All files are in/)
      assert.equal(await open(token, id.id), served)
      for (const [i, table] of tables.entries()) {
        assert.equal(
          (await rows(`SELECT 1 FROM campus.${table} WHERE payload IS NOT NULL`)).length,
          0,
        )
        let same = false
        for (const row of await rows(
          `SELECT object_key FROM campus.${table} WHERE object_key IS NOT NULL`,
        ))
          same ||= (await readAll(await store.download(row.object_key))).equals(before[i])
        assert.ok(same, table)
      }
      assert.match(tool('check'), / 0 missing/)
    })
    await t.test(
      'A failed save leaves no object, and a deleted file takes its object',
      async () => {
        await processEvents(worker)
        const start = await keys()
        await assert.rejects(
          scoped(api, { school: 'maple', user: 'staff-maple' }, async (tx) => {
            const at = { school: 'maple', area: 'crm', record: randomUUID(), label: 'x' }
            await saveObject(tx, at, Buffer.from('x'))
            assert.equal((await keys()).length, start.length + 1)
            throw Error('Stop')
          }),
          /Stop/,
        )
        assert.deepEqual(await keys(), start)
        const id = await attach(a, 'Gone.txt', 'Soon gone')
        assert.equal((await keys()).length, start.length + 1)
        assert.equal((await call('crm', a, { action: 'deleteFile', id })).status, 201)
        // The API cannot see or fill the queue. The worker empties it.
        await assert.rejects(
          scoped(api, { school: 'maple', user: 'staff-maple' }, (tx) =>
            tx.execute(sql`SELECT 1 FROM campus.object_deletions`),
          ),
          (e) => (e.cause ?? e).code === '42501',
        )
        assert.equal((await rows('SELECT 1 FROM campus.object_deletions')).length, 1)
        await processEvents(worker)
        assert.equal((await rows('SELECT 1 FROM campus.object_deletions')).length, 0)
        assert.deepEqual(await keys(), start)
        assert.deepEqual(
          start,
          (
            await rows(
              [...tables, 'learning_captions', 'photos', 'school_logos']
                .map((x) => `SELECT object_key FROM campus.${x} WHERE object_key IS NOT NULL`)
                .join(' UNION '),
            )
          )
            .map((x) => x.object_key)
            .sort(),
        )
      },
    )
    await t.test('A second copy of a part is discarded', async () => {
      const id = randomUUID()
      const part = (bytes) =>
        fetch(`${url}/learning/files/${id}/parts/0`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream', Authorization: 'Bearer ' + a },
          body: bytes,
        })
      const size = 4 * 1024 * 1024
      const made = await call('learning/files', a, { id, name: 'Long.txt', bytes: size + 10 })
      assert.equal(made.status, 201, JSON.stringify(made.data))
      for (const letter of ['a', 'b'])
        assert.equal((await part(Buffer.alloc(size, letter))).status, 201)
      assert.equal((await keys()).filter((k) => k.includes(id)).length, 1)
    })
  } finally {
    await owner.end()
  }
}
