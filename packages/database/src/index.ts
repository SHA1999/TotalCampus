import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
export { sql }
export const home = resolve(process.env.TC_HOME || resolve(__dirname, '../../../.local/demo'))
export function connection(kind: 'api' | 'worker') {
  const config = JSON.parse(readFileSync(resolve(home, kind + '.json'), 'utf8'))
  return drizzle(new Pool({ ...config, max: kind === 'worker' ? 2 : 8 }))
}
export type DB = ReturnType<typeof connection>
export type Tx = Parameters<Parameters<DB['transaction']>[0]>[0]
export type Actor = { school: string; user: string }
export async function scoped<T>(db: DB, actor: Actor, op: (tx: Tx) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT set_config('tc.school_id',${actor.school},true), set_config('tc.user_id',${actor.user},true)`,
    )
    return op(tx)
  })
}
