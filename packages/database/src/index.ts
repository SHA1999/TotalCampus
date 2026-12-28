import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Client, Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import { log } from '@campus/monitoring'
export { sql }
export const home = resolve(process.env.TC_HOME || resolve(__dirname, '../../../.local/demo'))
const amount = (name: string, usual: number) => {
  const value = Number(process.env[name])
  return Number.isInteger(value) && value > 0 ? value : usual
}
export function connection(kind: 'api' | 'worker') {
  const config = JSON.parse(readFileSync(resolve(home, kind + '.json'), 'utf8'))
  // The worker's loops can each hold one, and the messages of five schools go out side by side.
  const max = kind === 'worker' ? 8 : amount('TC_DB_CONNECTIONS', 10)
  const pool = new Pool({
    ...config,
    max,
    // A connection holds the plans of the queries it has run. Usually an idle one is closed after ten
    // seconds, and then the next rush makes every plan again at the moment it has the least time for it.
    min: max,
    maxLifetimeSeconds: 3600,
    // Without these limits one slow query could hold every connection and stop the whole API.
    connectionTimeoutMillis: 10000,
    statement_timeout: kind === 'worker' ? 120000 : amount('TC_DB_STATEMENT_MS', 20000),
    lock_timeout: 15000,
    idle_in_transaction_session_timeout: 120000,
  })
  // An idle connection can drop when the database restarts. Unhandled, that would end the process.
  pool.on('error', (err) => log.error('Database connection lost', { err }))
  return drizzle(pool)
}
// Hears what the database announces when a change commits. It is only a hint: after a lost connection the
// caller still looks for itself, so a missed announcement never loses work.
export function listen(kind: 'api' | 'worker', channel: string, heard: (what: string) => void) {
  const config = JSON.parse(readFileSync(resolve(home, kind + '.json'), 'utf8'))
  let client: Client | undefined
  let retry: NodeJS.Timeout | undefined
  let stopped = false
  const open = async () => {
    const next = new Client({ ...config, connectionTimeoutMillis: 10000, keepAlive: true })
    client = next
    let lost = false
    const again = () => {
      if (lost) return
      lost = true
      void next.end().catch(() => undefined)
      if (!stopped) retry = setTimeout(() => void open(), 5000)
    }
    next.on('error', again)
    next.on('end', again)
    next.on('notification', (message) => heard(message.payload ?? ''))
    try {
      await next.connect()
      await next.query('LISTEN ' + next.escapeIdentifier(channel))
    } catch {
      again()
    }
  }
  void open()
  return async () => {
    stopped = true
    clearTimeout(retry)
    await client?.end().catch(() => undefined)
  }
}
export type DB = ReturnType<typeof connection>
export type Tx = Parameters<Parameters<DB['transaction']>[0]>[0]
export type Actor = { school: string; user: string }

// Work outside the database, such as a stored object, that must be undone when the transaction fails.
const undo = new WeakMap<object, (() => Promise<void>)[]>()
export function onRollback(tx: Tx, step: () => Promise<void>) {
  const steps = undo.get(tx)
  if (!steps) throw Error('This transaction cannot undo work outside the database.')
  steps.push(step)
}
// Runs a transaction whose onRollback steps run if the work inside it throws. A failed COMMIT does not
// run them, because the server may have committed before the connection dropped.
async function attempt<T>(db: DB, op: (tx: Tx) => Promise<T>) {
  return db.transaction(async (tx) => {
    const steps: (() => Promise<void>)[] = []
    undo.set(tx, steps)
    try {
      return await op(tx)
    } catch (err) {
      await Promise.allSettled(steps.map((step) => step()))
      throw err
    }
  })
}
// When two transactions wait for each other, PostgreSQL cancels one and undoes all of it (40P01).
// That one starts again, so a person never has to press the button twice.
export async function undoable<T>(db: DB, op: (tx: Tx) => Promise<T>) {
  for (let tries = 1; ; tries++)
    try {
      return await attempt(db, op)
    } catch (err) {
      const { code, cause } = err as { code?: string; cause?: { code?: string } }
      if ((cause?.code ?? code) !== '40P01' || tries === 3) throw err
      await new Promise((done) => setTimeout(done, 50 * tries + Math.random() * 50))
    }
}
export async function scoped<T>(db: DB, actor: Actor, op: (tx: Tx) => Promise<T>) {
  return undoable(db, async (tx) => {
    await tx.execute(
      sql`SELECT set_config('tc.school_id',${actor.school},true), set_config('tc.user_id',${actor.user},true)`,
    )
    return op(tx)
  })
}
