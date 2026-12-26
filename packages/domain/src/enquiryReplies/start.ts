// The family's side of a reply: the button opens the admission form for the lead that got the email.
// Runs as the automation member. Nothing here trusts a lead or case ID from the request body.
import { classTitle, enquiryLink, enquiryStart, type EnquiryLink } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { event, invalid, Problem } from '../base'
import { openCase } from '../leadCase'
import { createCase } from '../onboarding/actions'
import { caseOf, ended, settingsOf } from '../onboarding/common'
import { onboardingWorkflow } from '../onboarding/definition'
import { linkUrl, opened } from '../onboarding/family'
import { familySession, readReplyToken } from '../onboarding/links'
import { instanceFor, recordHistory, routeEvents } from '../workflow'
import { admissionWindow } from './answers'

const gone = () =>
  new Problem(410, 'This link no longer works. Reply to the school’s email, or call the office.')

async function replyOf(tx: Tx, school: string, token: string, lock = false) {
  const link = readReplyToken(school, token)
  if (!link || link.expired) throw gone()
  // Locked before the case, as it is when staff change the lead.
  const [r] = (
    await tx.execute(sql`SELECT r.id,r.lead,r.grade,r.year,r.number,r.opened,e.student,e.guardian,e.phone,e.stage,e.profile
      FROM campus.enquiry_replies r JOIN campus.enquiries e ON (e.school_id,e.id)=(r.school_id,r.lead)
      WHERE r.id=${link.id} AND r.link_until IS NOT NULL ${lock ? sql`FOR UPDATE OF e` : sql``}`)
  ).rows as unknown as {
    id: string
    lead: string
    grade: number
    year: number
    number: string | null
    opened: string | null
    student: string
    guardian: string
    phone: string
    stage: string
    profile: Record<string, string> | null
  }[]
  if (!r || ['Lost', 'Admitted'].includes(r.stage)) throw gone()
  return r
}
type Found = Awaited<ReturnType<typeof replyOf>>

// The form of a case that is open already. Its own link asks for a code, as it always does.
async function formOf(tx: Tx, school: string, r: Found) {
  const [found] = (
    await tx.execute(sql`SELECT id,state FROM campus.onboardings WHERE lead_id=${r.lead}`)
  ).rows
  if (found) {
    if (ended(String(found.state))) throw gone()
    return linkUrl(school, await caseOf(tx, String(found.id)))
  }
  if ((await openCase(tx, r.lead)) !== null)
    throw new Problem(409, 'The school is opening your form. Try again in a minute.')
}
async function stillOpen(tx: Tx, r: Found) {
  const w = await admissionWindow(tx)
  if (!w.open || w.year !== r.year || !w.grades.includes(r.grade))
    throw new Problem(
      409,
      `Applications for ${classTitle(r.grade)} are closed now. Reply to the school’s email to ask what you can do.`,
    )
}

export async function openEnquiryLink(
  tx: Tx,
  school: string,
  input: unknown,
): Promise<EnquiryLink> {
  const { token } = enquiryLink.parse(input)
  const r = await replyOf(tx, school, token)
  const [s] = (await tx.execute(sql`SELECT name FROM campus.schools`)).rows
  if (!r.opened) {
    await tx.execute(sql`UPDATE campus.enquiry_replies SET opened=now() WHERE id=${r.id}`)
    await event(tx, r.lead, 'Family opened the application link')
  }
  const form = await formOf(tx, school, r)
  if (!form) await stillOpen(tx, r)
  return {
    school: String(s.name),
    form,
    guardian: r.guardian,
    student: /^(child of |name not given)/i.test(r.student) ? '' : r.student,
    grade: r.grade,
    year: r.year,
    phoneEnd: /^[6-9]\d{9}$/.test(r.phone) ? r.phone.slice(-4) : '',
    quotation: r.number,
  }
}

export async function startApplication(
  tx: Tx,
  school: string,
  input: unknown,
): Promise<{ form: string }> {
  const a = enquiryStart.parse(input)
  const r = await replyOf(tx, school, a.token, true)
  // Pressed twice, or opened on a second phone.
  const form = await formOf(tx, school, r)
  if (form) return { form }
  await stillOpen(tx, r)
  const known = /^[6-9]\d{9}$/.test(r.phone)
  if (!known && !a.phone) throw invalid('Enter your mobile number.')
  const year = JSON.stringify({ academicYear: String(r.year) })
  await tx.execute(sql`UPDATE campus.enquiries SET student=${a.student},phone=${known ? r.phone : a.phone!},grade=${r.grade},
    profile=coalesce(profile,'{}')||${year}::jsonb,version=version+1,updated=now() WHERE id=${r.lead}`)
  await event(tx, r.lead, 'Family started the application')
  await createCase(tx, r.lead, 'Enquiry')
  await tx.execute(sql`SELECT campus.raise_workflow_event(campus.school_ctx(),${onboardingWorkflow},'lead.won',${r.lead}::uuid,
    ${JSON.stringify({ lead: r.lead, reply: r.id })}::jsonb,${'lead.won:' + r.lead})`)
  // The family goes straight on to the form, so its workflow has to be there before they save.
  const started = async () =>
    (
      await tx.execute(
        sql`SELECT FROM campus.workflow_instances WHERE workflow=${onboardingWorkflow} AND subject_id=${r.lead}`,
      )
    ).rowCount
  for (let i = 0; i < 20 && !(await started()); i++) if (!(await routeEvents(tx))) break
  if (!(await started()))
    throw new Problem(503, 'The form could not be opened just now. Try again in a minute.')
  await recordHistory(
    tx,
    await instanceFor(tx, onboardingWorkflow, r.lead, false),
    'Action',
    'The family started the application from the reply to their enquiry',
    {},
    { actor: null },
  )
  const c = await caseOf(tx, r.lead, true)
  await tx.execute(sql`UPDATE campus.onboardings SET link_shared=now() WHERE id=${c.id}`)
  const url = linkUrl(school, c)
  // The email reached the family, which is what a code by email proves. More is asked only where the
  // school already holds the child's birth date or address, because the form would show them.
  const { identityCode } = await settingsOf(tx)
  if (identityCode && (r.profile?.birthDate || r.profile?.address)) return { form: url }
  await opened(tx, c)
  return { form: url + '#s=' + familySession(school, c.id, c.link_version) }
}
