// What a lead and its admission case keep in step.
import type { Edit } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { event, Problem } from './base'
import { loseDeal } from './managePipeline'

// The reference of the lead's admission case while it is under way, and '' while it is being opened.
export async function openCase(tx: Tx, lead: string) {
  const [r] = (await tx.execute(sql`SELECT campus.open_case(${lead}::uuid) AS reference`)).rows
  return r.reference as string | null
}
export const caseOpen = (reference: string) =>
  `Admission case ${reference ? reference + ' ' : ''}is open for this lead. Cancel it under Admissions first.`
// A lead with a running admission case is closed from the case, so the family's link stops as well.
export async function refuseOpenCase(tx: Tx, lead: string) {
  const reference = await openCase(tx, lead)
  if (reference !== null) throw new Problem(409, caseOpen(reference))
}

// A won lead has applied. It leaves New at once, and becomes Admitted when the case makes the student.
export const leadWon = (tx: Tx, lead: string) => leadApplied(tx, lead, 'deal won')
export async function leadApplied(tx: Tx, lead: string, why: string) {
  const moved =
    await tx.execute(sql`UPDATE campus.enquiries SET stage='Applied',version=version+1,updated=now()
      WHERE id=${lead} AND stage IN ('New','Contacted','Visit scheduled') AND grade IS NOT NULL`)
  if (moved.rowCount) await event(tx, lead, 'Stage changed to Applied · ' + why)
}
// Win: the lead's deal moves to Won, or one is made, so Deals and the case agree.
// The Won trigger raises lead.won, which opens the admission case.
export async function winLead(tx: Tx, lead: string) {
  await tx.execute(sql`SELECT FROM campus.enquiries WHERE id=${lead} FOR UPDATE`)
  const moved =
    await tx.execute(sql`UPDATE campus.deals SET stage='Won',probability=100,reason='',revision=revision+1
    WHERE lead=${lead} AND stage<>'Won'`)
  if (!moved.rowCount)
    await tx.execute(sql`INSERT INTO campus.deals(school_id,lead,title,amount,stage,probability,due,reason)
      SELECT campus.school_ctx(),${lead},'Admission',0,'Won',100,(now() AT TIME ZONE 'Asia/Kolkata')::date,''
      WHERE NOT EXISTS(SELECT FROM campus.deals WHERE lead=${lead})`)
  await event(tx, lead, 'Deal · Won')
  await leadWon(tx, lead)
}
// While its case is open, the stage of a lead follows the case.
const early = ['New', 'Contacted', 'Visit scheduled']
export const goesBack = (from: string, to: string) => from === 'Applied' && early.includes(to)

// The case ended without an admission, so its lead and deal close with the same reason.
export async function closeLead(tx: Tx, lead: string, reason: string) {
  const why = reason.slice(0, 200)
  const closed =
    await tx.execute(sql`UPDATE campus.enquiries SET stage='Lost',lost_reason=${why},follow_up=NULL,
      version=version+1,updated=now() WHERE id=${lead} AND stage NOT IN ('Admitted','Lost')`)
  if (!closed.rowCount) return
  await loseDeal(tx, lead, why)
  await event(tx, lead, ('Stage changed to Lost · ' + why).slice(0, 200))
}

type Details = Pick<Edit, 'student' | 'guardian' | 'phone' | 'grade'> & { email: string }
type Person = Record<string, unknown>
type Form = { student?: Person; guardians?: Person[]; parents?: Person }

// A correction to the lead reaches its admission case. Contact details do so until the case ends.
// The names and the class do so until the family sends the form, which then holds the answer.
export async function correctCase(tx: Tx, lead: string, old: Details, now: Details) {
  const contact = old.phone !== now.phone || old.email !== now.email
  const answers =
    old.student !== now.student || old.guardian !== now.guardian || old.grade !== now.grade
  if (!contact && !answers) return
  const [c] = (
    await tx.execute(sql`SELECT reference,state,phone,email,prefill,draft FROM campus.onboardings
      WHERE lead_id=${lead} AND state NOT IN ('Completed','Cancelled','Rejected') FOR UPDATE`)
  ).rows
  if (!c) return
  const form = ['Invited', 'Collecting', 'Corrections'].includes(String(c.state))
  if (answers && !form)
    throw new Problem(
      409,
      `The family has already sent the admission form of ${c.reference}. Use Ask for corrections in the case to change the names or the class.`,
    )
  if (!now.phone || !now.grade)
    throw new Problem(
      409,
      `Admission case ${c.reference} needs a mobile number and a class. Change them, but do not remove them.`,
    )
  // Only what still reads as it did on the lead changes. What the family typed stays.
  const follow = (value: unknown): Form => {
    const f = { ...((value ?? {}) as Form) }
    if (f.student && f.student.name === old.student) f.student = { ...f.student, name: now.student }
    if (f.parents)
      f.parents = Object.fromEntries(
        Object.entries(f.parents).map(([k, v]) => [k, v === old.guardian ? now.guardian : v]),
      )
    f.guardians = f.guardians?.map((g) => ({
      ...g,
      ...(g.name === old.guardian && { name: now.guardian }),
      ...(g.phone === old.phone && { phone: now.phone }),
      ...(g.email === old.email && { email: now.email }),
    }))
    return f
  }
  const phone = c.phone === old.phone ? now.phone : String(c.phone)
  const email = c.email === old.email ? now.email : String(c.email)
  const moved = phone !== c.phone
  await tx.execute(sql`UPDATE campus.onboardings SET student=CASE WHEN ${form} THEN ${now.student} ELSE student END,
    guardian=CASE WHEN ${form} THEN ${now.guardian} ELSE guardian END,grade=CASE WHEN ${form} THEN ${now.grade} ELSE grade END,
    section_id=CASE WHEN ${form && old.grade !== now.grade} THEN NULL ELSE section_id END,
    phone=${phone},email=${email},version=version+1,updated=now(),
    prefill=${JSON.stringify(form ? follow(c.prefill) : c.prefill)}::jsonb,
    draft=${JSON.stringify(form ? follow(c.draft) : c.draft)}::jsonb WHERE lead_id=${lead}`)
  // The person with the old number must not be able to use the link.
  if (moved)
    await tx.execute(sql`UPDATE campus.onboardings SET link_version=link_version+1,link_shared=NULL,opened=NULL,
      code_hash=NULL,code_expires=NULL,code_attempts=0,codes_sent=0 WHERE lead_id=${lead}`)
  await event(
    tx,
    lead,
    `Admission case ${c.reference} corrected` +
      (moved ? ' · the old link stopped, send the new one' : ''),
  )
}
