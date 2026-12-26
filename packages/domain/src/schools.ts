import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { LocalSchool, SchoolEntry } from '@campus/contracts'
import { home, sql, type DB, type Tx } from '@campus/database'

// The school behind a code, or nothing. There is deliberately no way to list schools from the API.
export async function findSchool(db: DB | Tx, code: string) {
  const [row] = (await db.execute(sql`SELECT * FROM campus.find_school(${code})`)).rows
  return row as (SchoolEntry & { school: string | null }) | undefined
}
export async function schoolExists(db: DB | Tx, id: string) {
  const [row] = (await db.execute(sql`SELECT campus.school_exists(${id}) AS found`)).rows
  return row.found === true
}
export async function schoolPaused(tx: Tx, id: string) {
  const [row] = (await tx.execute(sql`SELECT campus.school_paused(${id}) AS paused`)).rows
  return row.paused === true
}
// The schools on this computer, for the offline sign-in form. tools/database.mjs writes the file.
export function localSchools(): LocalSchool[] {
  const path = join(home, 'schools.json')
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : []
}
