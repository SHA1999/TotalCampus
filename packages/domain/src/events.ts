import { scoped, sql, type DB } from '@campus/database'
import { log } from '@campus/monitoring'
import { schoolsWithWork } from './waiting'
import { dispatch } from './delivery'
import { deliverNotifications } from './notifications'
import { chaseRequests, closeLeavers, escalateOverdue } from './followUp'
import { runSequences } from './growth'
import { sendCaseMessages } from './onboarding'
import { runWorkflows } from './workflow'
import { removeObjects } from './objects'

// Uploads that nothing uses are cleared once an hour.
const cleaned = new Map<string, number>()
// Missed first responses and due sequence steps are checked once a minute.
const escalated = new Map<string, number>()

// With the API connection, workflows also run, acting as each school's automation member.
// The worker moves cases on their own (moveCases), so that no slow email holds them up.
// True when more messages may be waiting to go out.
export async function processEvents(db: DB, api?: DB, workflows = true) {
  const schools = (await db.execute(sql`SELECT id FROM campus.schools ORDER BY id`)).rows
  const all = schools.map((x) => String(x.id))
  // Workflows in this round can queue a message themselves, so with them every school is looked at.
  const writing = new Set(
    api && !workflows
      ? (await db.execute(sql`SELECT school FROM campus.schools_with_messages()`)).rows.map((x) =>
          String(x.school),
        )
      : all,
  )
  const busy = new Set(
    api && !workflows
      ? (await schoolsWithWork(db)).filter((x) => x.messages).map((x) => x.school)
      : all,
  )
  // A school with nothing waiting is visited once a minute, for the checks below that depend on the time.
  const checks = (id: string) => Date.now() - (escalated.get(id) ?? 0) > 60000
  const waiting = all.filter((id) => busy.has(id) || writing.has(id) || checks(id))
  const problems: unknown[] = []
  let more = false
  const schoolRound = async (id: string) => {
    await dispatch(db, id, api)
    if (api) {
      if (workflows) await runWorkflows(api, id)
      await sendCaseMessages(api, id, writing.has(id))
    }
    if (await deliverNotifications(db, id, api)) more = true
    if (checks(id)) {
      await escalateOverdue(db, id)
      await chaseRequests(db, id)
      await closeLeavers(db, id)
      await runSequences(db, id)
      escalated.set(id, Date.now())
    }
    await scoped(db, { school: id, user: 'worker' }, async (tx) => {
      await tx.execute(sql`DELETE FROM campus.media WHERE expires<=now()`)
      if (Date.now() - (cleaned.get(id) ?? 0) > 3600000) {
        await tx.execute(sql`SELECT campus.clean_files()`)
        cleaned.set(id, Date.now())
      }
      await removeObjects(tx)
      await tx.execute(sql`WITH batch AS (
     SELECT school_id,id FROM campus.events WHERE processed IS NULL ORDER BY created LIMIT 50 FOR UPDATE SKIP LOCKED
   ), claimed AS (
     UPDATE campus.events e SET processed=now() FROM batch b WHERE (e.school_id,e.id)=(b.school_id,b.id)
     RETURNING e.school_id,e.id,e.action
   ) INSERT INTO campus.activity SELECT school_id,id,action FROM claimed ON CONFLICT DO NOTHING`)
    })
  }
  // Several schools side by side, so that the slow email service of one does not hold up the others.
  // A school that fails does not stop the rest either.
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      for (let id = waiting.shift(); id; id = waiting.shift())
        await schoolRound(id).catch((err) => {
          log.error('Work for a school failed', { err, school: id })
          problems.push(err)
        })
    }),
  )
  if (problems.length) throw problems[0]
  return more
}
