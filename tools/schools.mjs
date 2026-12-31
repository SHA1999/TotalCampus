import { randomBytes, scryptSync } from 'node:crypto'

// This machine, unless `tools/database.mjs migrate` wrote down where PostgreSQL is.
export function databaseHost(read) {
  try {
    return read('host')
  } catch {
    return '127.0.0.1'
  }
}

// The names for the offline sign-in form. The API itself cannot list schools.
export async function writeSchools(client, put) {
  const found = await client.query("SELECT to_regclass('campus.schools') AS found")
  if (!found.rows[0].found) return
  const { rows } = await client.query(
    `SELECT id,CASE id WHEN 'platform' THEN name||' (owner portal)' ELSE name END AS name
     FROM campus.schools ORDER BY id='platform',id NOT IN ('maple','cedar'),id DESC`,
  )
  put('schools.json', JSON.stringify(rows, null, 2))
}

// The company's own tenant and its first owner. Returns nothing when it is already open.
// The password is only kept here for the built-in sign-in.
export async function openPlatform(client, name, owner, local) {
  // Tests also build a database as it was before the portal.
  const found = await client.query("SELECT to_regclass('campus.platform_operators') AS found")
  if (!found.rows[0].found) return
  const login = 'staff-platform'
  const made = await client.query(
    "INSERT INTO campus.schools(id,name) VALUES('platform',$1) ON CONFLICT DO NOTHING",
    [name],
  )
  if (!made.rowCount) return
  const password = randomBytes(12).toString('hex')
  const salt = randomBytes(32).toString('hex')
  await client.query(
    `INSERT INTO campus.memberships(school_id,user_id,display_name,profiles,password_hash)
     VALUES('platform',$1,$2,ARRAY['Admin'],$3)`,
    [login, owner, local ? salt + ':' + scryptSync(password, salt, 64).toString('hex') : null],
  )
  await client.query("INSERT INTO campus.platform_operators(login,role) VALUES($1,'Owner')", [
    login,
  ])
  await client.query('INSERT INTO campus.platform_settings(company) VALUES($1)', [name])
  return { login, password }
}
