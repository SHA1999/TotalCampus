import { scoped, sql, type Actor, type DB, type Tx } from '@campus/database'
import { Problem } from './base'
import { touchSession } from './security'

// A signed-in request carries its membership revision and session. Webhooks pass neither.
export function asStaff<T>(
  db: DB,
  actor: Actor & { revision?: number; session?: string },
  op: (tx: Tx) => Promise<T>,
) {
  return scoped(db, actor, async (tx) => {
    const result = await tx.execute(sql`SELECT revision FROM campus.memberships`)
    if (
      result.rows.length !== 1 ||
      (actor.revision !== undefined && result.rows[0].revision !== actor.revision)
    )
      throw new Problem(403, 'Your school membership is inactive.')
    if (actor.session) await touchSession(tx, actor.session)
    return op(tx)
  })
}
