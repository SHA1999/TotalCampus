import { scoped, sql, type Actor, type DB, type Tx } from '@campus/database'
import { Problem } from './base'
import { touchSession } from './security'

// The company that runs CampusWeave paused or closed this school. See docs/platform.md.
export const paused = () =>
  new Problem(423, 'This school’s account is paused. Contact the school office or CampusWeave.')

// A signed-in request carries its membership revision and session. Webhooks pass neither.
export function asStaff<T>(
  db: DB,
  actor: Actor & { revision?: number; session?: string },
  op: (tx: Tx) => Promise<T>,
) {
  return scoped(db, actor, async (tx) => {
    const result = await tx.execute(
      sql`SELECT revision,campus.school_paused(campus.school_ctx()) AS paused FROM campus.memberships`,
    )
    if (
      result.rows.length !== 1 ||
      (actor.revision !== undefined && result.rows[0].revision !== actor.revision)
    )
      throw new Problem(403, 'Your school membership is inactive.')
    if (actor.session) {
      // Webhooks and background work carry on, so no payment that a provider reports is lost.
      if (result.rows[0].paused) throw paused()
      await touchSession(tx, actor.session)
    }
    return op(tx)
  })
}
