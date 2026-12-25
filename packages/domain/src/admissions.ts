import { sql, type Tx } from '@campus/database'
import {
  createEnquiry,
  changeEnquiry,
  id as validId,
  type Edit,
  type Draft,
  type LeadTwin,
} from '@campus/contracts'
import { byAutomation } from './history'
import { changeLeadBranch, chosenBranch } from './branches'
import { invalid, Problem, event, requireAccess, writable, missing } from './base'
import { loseDeal } from './managePipeline'
import { correctCase, goesBack, refuseOpenCase } from './leadCase'
import { chooseParent } from './onboarding/matches'

// An open lead for the same child, whoever owns it.
export async function findTwin(
  tx: Tx,
  e: { student: string; phone: string; email: string },
  except: string | null = null,
) {
  const [twin] = (
    await tx.execute(sql`SELECT id,student,stage,created,owner
      FROM campus.lead_twin(${e.student},${e.phone},${e.email},${except}::uuid)`)
  ).rows
  return twin as LeadTwin | undefined
}

export async function create(tx: Tx, input: Draft) {
  await writable(tx, false)
  const e = createEnquiry.parse(input)
  const email = e.email ?? e.contact?.email ?? ''
  if (e.email !== undefined && e.contact?.email !== undefined && e.email !== e.contact.email)
    throw invalid('Provide one guardian email address.')
  if (!e.phone && !email) throw invalid('Enter a guardian email or mobile number.')
  if (!e.phone && (e.contact?.opted || e.contact?.consent))
    throw invalid('Add a phone number before recording phone consent.')
  if (e.checkTwin) {
    // Two desks adding the same family at once wait for each other here, as captured leads do.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(26,hashtext(campus.school_ctx()))`)
    const twin = await findTwin(tx, { ...e, email }, e.id)
    if (twin) throw new Problem(409, `${twin.student} is already a lead with ${twin.owner}.`)
  }
  const branch = (await chosenBranch(tx, e.branchId))?.id ?? null
  const result = await tx.execute(sql`INSERT INTO campus.enquiries
 (school_id,id,student,guardian,grade,source,phone,follow_up,note,profile,referred_by,branch_id)
 VALUES(campus.school_ctx(),${e.id},${e.student},${e.guardian},${e.grade},${e.source},${e.phone},${e.followUp},${e.note},${JSON.stringify(e.profile ?? {})}::jsonb,${e.referredBy ?? ''},${branch}::uuid)
 ON CONFLICT(school_id,id) DO NOTHING RETURNING id`)
  if (result.rowCount) {
    if (email || e.contact)
      await tx.execute(
        sql`UPDATE campus.contacts SET email=${email},opted=${e.contact?.opted ?? false},consent=${e.contact?.consent ?? false} WHERE lead=${e.id}`,
      )
    if (e.knownParent) await chooseParent(tx, e.id, e.knownParent)
    await event(tx, e.id, 'Lead created')
  } else {
    const existing =
      await tx.execute(sql`SELECT 1 FROM campus.enquiries WHERE id=${e.id} AND EXISTS(SELECT FROM campus.contacts WHERE lead=${e.id} AND email=${email} AND opted=${e.contact?.opted ?? false} AND consent=${e.contact?.consent ?? false}) AND profile=${JSON.stringify(e.profile ?? {})}::jsonb
    AND student=${e.student} AND guardian=${e.guardian} AND grade=${e.grade}
    AND source=${e.source} AND phone=${e.phone} AND follow_up IS NOT DISTINCT FROM ${e.followUp}::date AND note=${e.note}`)
    if (!existing.rowCount) throw new Problem(409, 'This request ID is already in use.')
  }
  return { id: e.id }
}
// direct is only for importing students the school already has; staff admit through the admission case.
export async function edit(tx: Tx, key: string, input: Edit, direct = false) {
  await writable(tx, false)
  const id = validId.parse(key),
    e = changeEnquiry.parse(input)
  const [old] = (
    await tx.execute(
      sql`SELECT stage,version,student,guardian,phone,grade,source,follow_up::text AS "followUp",note,profile,
        referred_by AS "referredBy",branch_id AS "branchId" FROM campus.enquiries WHERE id=${id} AND EXISTS(SELECT FROM campus.contacts WHERE lead=${id}) FOR UPDATE`,
    )
  ).rows
  if (!old) throw missing()
  if (old.version !== e.version)
    throw new Problem(409, 'Record updated elsewhere. Refresh before editing.')
  if (old.stage === 'Admitted') throw new Problem(409, 'An admitted lead is locked.')
  const [contact] = (
    await tx.execute(sql`SELECT email,revision FROM campus.contacts WHERE lead=${id} FOR UPDATE`)
  ).rows
  if (!contact) throw missing()
  if (!e.phone && !(e.email ?? contact.email))
    throw invalid('Enter a guardian email or mobile number.')
  if (e.email !== undefined && e.email !== contact.email) {
    if (e.contactRevision !== contact.revision)
      throw new Problem(409, 'Contact changed. Refresh the lead before updating its email.')
    await tx.execute(sql`UPDATE campus.contacts SET email=${e.email} WHERE lead=${id}`)
  }
  const admitting = e.stage === 'Admitted',
    lost = e.stage === 'Lost'
  const reason = lost ? (e.lostReason ?? '') : ''
  if (lost && !reason) throw invalid('Enter why the lead was lost.')
  if (!e.grade && (admitting || e.stage === 'Applied'))
    throw invalid('Choose the class before this lead moves to ' + e.stage + '.')
  if (admitting && !direct)
    throw new Problem(
      409,
      'Use Win to open the admission case. The student is created there once the documents and fee are done.',
    )
  if ((lost && old.stage !== 'Lost') || goesBack(String(old.stage), e.stage))
    await refuseOpenCase(tx, id)
  if (admitting) {
    // A family that applied online is admitted from Applications, after accepting the offer.
    const [application] = (
      await tx.execute(sql`SELECT status FROM campus.applications WHERE id=${id}`)
    ).rows
    if (application && application.status !== 'Accepted')
      throw new Problem(409, 'Admit this family from Applications once they accept the offer.')
  }
  await tx.execute(sql`UPDATE campus.enquiries SET profile=coalesce(${e.profile ? JSON.stringify(e.profile) : null}::jsonb,profile),student=${e.student},guardian=${e.guardian},phone=${e.phone},grade=${e.grade},
 source=${e.source},follow_up=${admitting || lost ? null : e.followUp},note=${e.note},stage=${e.stage},lost_reason=${reason},
 referred_by=coalesce(${e.referredBy ?? null},referred_by),version=version+1,updated=now()
 WHERE id=${id}`)
  if (!direct)
    await correctCase(
      tx,
      id,
      { ...(old as Edit), email: String(contact.email) },
      {
        ...e,
        email: e.email ?? String(contact.email),
      },
    )
  if (e.branchId && e.branchId !== old.branchId) await changeLeadBranch(tx, id, e.branchId)
  if (lost && old.stage !== 'Lost') await loseDeal(tx, id, reason)
  if (admitting) {
    // Only the student import comes here. Those students are already at the school, so no admission
    // fee is raised. A new family pays theirs in the admission case.
    await tx.execute(sql`INSERT INTO campus.enrolments(school_id,enquiry_id,grade)
      VALUES(campus.school_ctx(),${id},${e.grade})`)
  }
  const changed = changes(old, e, e.email !== undefined && e.email !== contact.email)
  const moved =
    old.stage === e.stage ? '' : 'Stage changed to ' + e.stage + (lost ? ' · ' + reason : '')
  await event(tx, id, [moved, changed].filter(Boolean).join(' · ') || 'Lead saved, no changes')
  return { id }
}
// Names what an edit changed. "notes" stays last, because the note on a lead takes its author from it.
function changes(old: Record<string, unknown>, e: Edit, email: boolean) {
  const profile = (old.profile ?? {}) as Record<string, unknown>
  const closed = e.stage === 'Admitted' || e.stage === 'Lost'
  const parts = [
    old.student !== e.student && 'student name',
    old.guardian !== e.guardian && 'guardian name',
    old.phone !== e.phone && 'phone number',
    email && 'email',
    old.grade !== e.grade && 'class',
    old.source !== e.source && 'source',
    e.branchId && old.branchId !== e.branchId && 'branch',
    !closed && old.followUp !== e.followUp && 'follow-up date',
    e.profile && (profile.temperature ?? 'Unrated') !== e.profile.temperature && 'temperature',
    ((e.profile &&
      Object.entries(e.profile).some(
        ([key, value]) => key !== 'temperature' && (profile[key] ?? '') !== value,
      )) ||
      (e.referredBy !== undefined && old.referredBy !== e.referredBy)) &&
      'other details',
    old.note !== e.note && 'notes',
  ].filter(Boolean)
  const list = parts.join(', ') + ' updated'
  return parts.length ? list[0].toUpperCase() + list.slice(1) : ''
}
export async function timeline(tx: Tx, key: string) {
  await requireAccess(tx, 'crmRead')
  const id = validId.parse(key)
  const result = await tx.execute(sql`SELECT a.summary,e.created,
   CASE WHEN ${byAutomation} THEN NULL ELSE coalesce(d.name,e.actor) END AS actor FROM campus.activity a
 JOIN campus.events e ON (a.school_id,a.event_id)=(e.school_id,e.id)
 LEFT JOIN campus.directory() d ON d.login=e.actor
 WHERE e.enquiry_id=${id} AND EXISTS(SELECT FROM campus.contacts WHERE lead=${id}) ORDER BY e.created DESC LIMIT 20`)
  // Assignments are recorded by sign-in name. Staff read the person's name.
  const people = new Map(
    (await tx.execute(sql`SELECT login,name FROM campus.directory()`)).rows.map((p) => [
      String(p.login),
      String(p.name),
    ]),
  )
  return result.rows.map((r) => ({
    ...r,
    summary: String(r.summary).replace(
      /^(Task assigned · |Owner changed to )([^\s·]+)/,
      (_, start: string, login: string) => start + (people.get(login) ?? login),
    ),
  }))
}
