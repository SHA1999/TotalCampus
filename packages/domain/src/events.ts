import { scoped, sql, type DB } from '@campus/database'
import { dispatch } from './delivery'
import { deliverNotifications } from './notifications'

export async function processEvents(db: DB) {
  const schools = (await db.execute(sql`SELECT id FROM campus.schools ORDER BY id`)).rows
  for (const { id } of schools) {
    await dispatch(db, String(id))
    await deliverNotifications(db, String(id))
    await scoped(db, { school: String(id), user: 'worker' }, async (tx) => {
      await tx.execute(sql`DELETE FROM campus.media WHERE expires<=now()`)
      await tx.execute(sql`WITH batch AS (
     SELECT school_id,id FROM campus.events WHERE processed IS NULL ORDER BY created LIMIT 50 FOR UPDATE SKIP LOCKED
   ), claimed AS (
     UPDATE campus.events e SET processed=now() FROM batch b WHERE (e.school_id,e.id)=(b.school_id,b.id)
     RETURNING e.school_id,e.id,e.action
   ) INSERT INTO campus.activity SELECT school_id,id,action FROM claimed ON CONFLICT DO NOTHING`)
    })
  }
}
