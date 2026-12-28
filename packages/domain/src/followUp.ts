import { scoped, sql, type Tx, type DB } from '@campus/database'
import type { Command } from '@campus/contracts'
import { event, invalid, missing, Problem } from './base'
import { conflict } from './conflict'
import { openCase } from './leadCase'

// Folds a duplicate lead into the one to keep: conversation, files, tasks, visits and deal move across,
// missing contact details are filled in, and the duplicate closes as lost.
export async function mergeLeads(tx: Tx, c: Extract<Command, { action: 'merge' }>) {
  const keep = c.keep.toLowerCase(),
    remove = c.remove.toLowerCase()
  if (keep === remove) throw invalid('Choose two different leads.')
  const { rows } =
    await tx.execute(sql`SELECT e.id,e.student,e.stage,c.phone,c.email,c.opted,c.sms_opted,c.consent,
      EXISTS(SELECT FROM campus.applications a WHERE a.id=e.id) AS applied,
      (SELECT count(*)::int FROM campus.deals d WHERE d.lead=e.id) AS deals
    FROM campus.enquiries e JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)
    WHERE e.id IN (${keep},${remove}) ORDER BY e.id FOR UPDATE OF e,c`)
  const kept = rows.find((r) => r.id === keep),
    gone = rows.find((r) => r.id === remove)
  if (!kept || !gone) throw missing()
  if (gone.stage === 'Admitted')
    throw new Problem(409, 'Keep the admitted lead and merge the other into it.')
  if (gone.stage === 'Lost') throw new Problem(409, 'This lead is already closed.')
  // Someone else may have just merged this pair the other way round.
  if (kept.stage === 'Lost')
    throw new Problem(
      409,
      'The lead you chose to keep is closed as Lost. Refresh and choose again.',
    )
  if ((await openCase(tx, remove)) !== null)
    throw new Problem(409, 'Keep the lead with the admission case and merge the other into it.')
  if (gone.applied)
    throw new Problem(
      409,
      'Keep the lead that came from the online application and merge the other into it.',
    )
  if (Number(gone.deals) && Number(kept.deals))
    throw new Problem(409, 'Both leads have deals. Close one deal before merging.')
  await tx.execute(sql`SET CONSTRAINTS campus.media_call_fkey DEFERRED`)
  for (const table of [
    'interactions',
    'media',
    'tasks',
    'deals',
    'visits',
    'enquiry_replies',
  ] as const)
    await tx.execute(
      sql`UPDATE ${sql.identifier('campus')}.${sql.identifier(table)} SET lead=${keep} WHERE lead=${remove}`,
    )
  await tx.execute(sql`SELECT campus.merge_lead_photos(${remove}::uuid,${keep}::uuid)`)
  const samePhone = !!kept.phone && kept.phone === gone.phone
  await tx.execute(sql`UPDATE campus.contacts SET
      email=CASE WHEN email='' THEN ${String(gone.email)} ELSE email END,
      opted=opted OR (${samePhone} AND ${!!gone.opted}),
      sms_opted=sms_opted OR (${samePhone} AND ${!!gone.sms_opted}),
      consent=consent OR (${samePhone} AND ${!!gone.consent}),
      revision=revision+1 WHERE lead=${keep}`)
  const reason = ('Duplicate of ' + kept.student).slice(0, 200)
  await tx.execute(sql`UPDATE campus.enquiries SET stage='Lost',lost_reason=${reason},follow_up=NULL,
    version=version+1,updated=now() WHERE id=${remove}`)
  await event(tx, remove, 'Merged into ' + kept.student)
  await event(tx, keep, 'Merged a duplicate lead for ' + gone.student)
  return { id: keep }
}

export async function readAlerts(tx: Tx, c: Extract<Command, { action: 'readAlerts' }>) {
  await tx.execute(
    c.ids.length
      ? sql`UPDATE campus.staff_alerts SET read_at=now() WHERE read_at IS NULL AND id=ANY(${sql.param(c.ids)}::uuid[])`
      : sql`UPDATE campus.staff_alerts SET read_at=now() WHERE read_at IS NULL`,
  )
  return { ok: true }
}

export async function saveHours(tx: Tx, c: Extract<Command, { action: 'hours' }>) {
  if (c.closes <= c.opens) throw invalid('Closing time must be after opening time.')
  const days = sql`${sql.param([...new Set(c.days)].sort())}::int[]`
  const done =
    c.version === 0
      ? await tx.execute(sql`INSERT INTO campus.crm_settings(school_id,business_hours,days,opens,closes)
        VALUES(campus.school_ctx(),${c.businessHours},${days},${c.opens},${c.closes}) ON CONFLICT DO NOTHING`)
      : await tx.execute(sql`UPDATE campus.crm_settings SET business_hours=${c.businessHours},days=${days},
        opens=${c.opens},closes=${c.closes},version=version+1 WHERE version=${c.version}`)
  if (!done.rowCount) throw conflict()
  return { ok: true }
}

export async function saveSupport(tx: Tx, c: Extract<Command, { action: 'support' }>) {
  if (c.owner) {
    const [who] = (await tx.execute(sql`SELECT campus.may_handle_requests(${c.owner}) AS ok`)).rows
    if (!who.ok) throw invalid('Choose somebody who works in the CRM.')
  }
  const done =
    c.version === 0
      ? await tx.execute(sql`INSERT INTO campus.crm_settings(school_id,support_owner,support_days)
        VALUES(campus.school_ctx(),${c.owner},${c.days}) ON CONFLICT DO NOTHING`)
      : await tx.execute(sql`UPDATE campus.crm_settings SET support_owner=${c.owner},support_days=${c.days},
        version=version+1 WHERE version=${c.version}`)
  if (!done.rowCount) throw conflict()
  return { ok: true }
}

// Run by the worker. Each deadline of a request from a family is announced once.
export async function chaseRequests(db: DB, school: string) {
  await db.execute(sql`SELECT campus.chase_requests(${school})`)
}

// Run by the worker. The sign-in of a staff member stops when their last day has passed.
export async function closeLeavers(db: DB, school: string) {
  await scoped(db, { school, user: 'worker' }, (tx) =>
    tx.execute(sql`SELECT campus.close_leavers()`),
  )
}

// Run by the worker. Each overdue first response is escalated once.
export async function escalateOverdue(db: DB, school: string) {
  const [row] = (await db.execute(sql`SELECT campus.escalate_overdue(${school}) AS n`)).rows
  return Number(row?.n ?? 0)
}
