import { scoped, sql, type Actor, type DB, type Tx } from '@campus/database'
import { Problem } from './base'

export function asStaff<T>(db: DB, actor: Actor, op: (tx: Tx) => Promise<T>) {
  return scoped(db, actor, async (tx) => {
    const result = await tx.execute(sql`SELECT revision FROM campus.memberships`)
    if (
      result.rows.length !== 1 ||
      ('revision' in actor && result.rows[0].revision !== actor.revision)
    )
      throw new Problem(403, 'Your school membership is inactive.')
    return op(tx)
  })
}
