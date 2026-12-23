// The names for the offline sign-in form. The API itself cannot list schools.
export async function writeSchools(client, put) {
  const found = await client.query("SELECT to_regclass('campus.schools') AS found")
  if (!found.rows[0].found) return
  const { rows } = await client.query(
    "SELECT id,name FROM campus.schools ORDER BY id NOT IN ('maple','cedar'), id DESC",
  )
  put('schools.json', JSON.stringify(rows, null, 2))
}
