// The onboarding workflow's actions. Each runs as the school's automation member inside one transaction
// with its job, and checks what is already done so that a retry is safe.
import { randomUUID } from 'node:crypto'
import {
  className,
  classTitle,
  fillMessage,
  namesFrom,
  type FamilyApplication,
  type FeeQuote,
  type MessageKind,
  type StudentDetails,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { Problem } from '../base'
import { channelsReady, messageRule, placeMessage } from '../messaging'
import { chargeStudents, exactShare, planGoods, instalmentShare } from '../billing'
import { concessions, digest, lockLedger, post, receivable, schoolToday } from '../ledger'
import { feeAdvances } from '../onlineFees'
import { askGateway, paymentGateway } from '../gateways'
import { joiningBranch } from '../branches'
import { placeStudent } from '../academics'
import { moveTo, registerActions, registerWorkflow, type JobContext } from '../workflow'
import { runChecks, recordChecks } from './checks'
import { linkParents, mainGuardian, questions, refreshMatches } from './matches'
import { admissionNumber, caseOf, leadEvent, pad, rupees, settingsOf, type CaseRow } from './common'
import { onboardingDefinition } from './definition'
import { activationToken } from './links'
import { account } from '../accounts'
import { addStudentDetails } from '../studentRecords'
import { closeLead, winLead } from '../leadCase'

const days = (n: number) => new Date(Date.now() + n * 86_400_000)
const pretty = (d: Date | string) =>
  new Date(d).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })
const firstName = (name: string) => name.split(' ')[0]
async function schoolName(tx: Tx) {
  const [s] = (await tx.execute(sql`SELECT name FROM campus.schools`)).rows
  return String(s?.name ?? 'the school')
}

// Messages never carry the birth date, identity number or document contents. Links are rendered when sent.
async function facts(tx: Tx, c: CaseRow, extra: Record<string, string>) {
  return {
    guardian: c.guardian,
    student: c.student,
    first_name: firstName(c.student),
    class: className(c.grade),
    school: await schoolName(tx),
    link: '{link}',
    until: pretty(c.link_expires),
    reference: c.reference,
    ...extra,
  }
}
// The channels that can carry messages for this school now.
export async function connectedChannels(tx: Tx) {
  return channelsReady(tx, await currentSchool(tx))
}
async function currentSchool(tx: Tx) {
  const [{ school }] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows
  return String(school)
}
// Follows the school's rule for this message. Returns whether a channel carries it. Otherwise the message
// waits for staff under Tasks, or the school turned it off.
export async function queueMessage(
  tx: Tx,
  c: CaseRow,
  purpose: MessageKind,
  key: string,
  extra: Record<string, string> = {},
) {
  const rule = await messageRule(tx, purpose)
  if (!rule.enabled) return false
  const values = await facts(tx, c, extra)
  const channel = await placeMessage(
    tx,
    await currentSchool(tx),
    { kind: purpose, lead: c.lead_id, phone: c.phone, email: c.email },
    {
      key,
      onboarding: c.id,
      subject: fillMessage(rule.subject, values),
      body: fillMessage(rule.body, values),
      facts: values,
    },
  )
  return !!channel
}

const academicYear = (value: unknown) => {
  const m = /(20\d\d)/.exec(String(value ?? ''))
  return m ? Number(m[1]) : undefined
}

// What a case takes from its lead, and from the online application with the same id, if any.
export async function caseFacts(tx: Tx, id: string) {
  const [lead] = (
    await tx.execute(sql`SELECT e.student,e.guardian,e.phone,e.grade,e.profile,e.parents,e.stage,coalesce(k.email,'') AS email
      FROM campus.enquiries e LEFT JOIN campus.contacts k ON (k.school_id,k.lead)=(e.school_id,e.id)
      WHERE e.id=${id} FOR UPDATE OF e`)
  ).rows
  if (!lead) throw new Problem(409, 'The lead no longer exists.')
  if (lead.stage === 'Admitted') throw new Problem(409, 'This lead is already admitted.')
  if (!lead.grade) throw new Problem(409, 'The lead has no class. Add one to the lead, then retry.')
  if (!/^[6-9]\d{9}$/.test(String(lead.phone)))
    throw new Problem(
      409,
      'The lead has no 10 digit mobile number. Add one to the lead, then retry.',
    )
  const [app] = (
    await tx.execute(sql`SELECT year,birth_date::text,relationship,email,address,previous_school,previous_admission,status
      FROM campus.applications WHERE id=${id}`)
  ).rows
  const [window] = (await tx.execute(sql`SELECT year FROM campus.admission_settings`)).rows
  const profile = (lead.profile ?? {}) as Record<string, string>
  const year =
    (app?.year as number | undefined) ??
    academicYear(profile.academicYear) ??
    (window?.year as number | undefined) ??
    Number(await schoolToday(tx).then((d) => d.slice(0, 4)))
  const email = String(app?.email || lead.email || '')
  const previous = String(app?.previous_school || profile.previousSchool || '')
  const main = {
    name: String(lead.guardian),
    relationship: String(app?.relationship || profile.relationship || 'Parent'),
    phone: String(lead.phone),
    email,
    occupation: '',
  }
  const prefill: Partial<FamilyApplication> = {
    student: {
      name: String(lead.student),
      birthDate: String(app?.birth_date || profile.birthDate || ''),
      gender: undefined as never,
      identityNumber: '',
    },
    // A name nobody has given yet is null, and the form asks for it.
    parents: (lead.parents ?? namesFrom([main])) as FamilyApplication['parents'],
    guardians: [main],
    address: String(app?.address || profile.address || ''),
    previousSchool: { name: previous, lastGrade: '', board: '' },
    admissionType: app?.previous_admission ? 'Returning' : previous ? 'Transfer' : 'New',
    medical: '',
  }
  return { lead, application: !!app, year, email, prefill }
}

// The last fee quotation for the class and year of a case.
async function quotedFee(tx: Tx, lead: string, grade: number, year: number) {
  const [q] = (
    await tx.execute(sql`SELECT number,admission::float8,concession::float8,concession_reason AS reason,
      valid_until>=(now() AT TIME ZONE 'Asia/Kolkata')::date AS valid FROM campus.enquiry_replies
      WHERE lead=${lead} AND grade=${grade} AND year=${year} AND number IS NOT NULL ORDER BY created DESC LIMIT 1`)
  ).rows
  return q as
    | { number: string; admission: number; concession: number; reason: string; valid: boolean }
    | undefined
}

// Makes the case.
export async function createCase(tx: Tx, id: string, origin: CaseRow['origin'] = 'Lead') {
  const s = await settingsOf(tx)
  const { lead, application, year, email, prefill } = await caseFacts(tx, id)
  const [n] = (
    await tx.execute(sql`SELECT campus.next_number('reference',${s.referencePrefix},${year}) AS n`)
  ).rows
  const reference = `${s.referencePrefix}-${year}-${pad(Number(n.n), 6)}`
  await tx.execute(sql`INSERT INTO campus.onboardings(school_id,id,reference,lead_id,application_id,year,grade,admission_type,
      student,guardian,phone,email,prefill,link_expires,state,origin)
    VALUES(campus.school_ctx(),${id},${reference},${id},${application ? id : null},${year},${lead.grade},${prefill.admissionType},
      ${lead.student},${lead.guardian},${lead.phone},${email},${JSON.stringify(prefill)}::jsonb,
      ${days(s.linkDays).toISOString()}::timestamptz,${'Invited'},${origin})`)
  await leadEvent(tx, id, 'Onboarding started · ' + reference)
  // The family was promised this price, so nobody has to enter the concession again.
  const quoted = await quotedFee(tx, id, Number(lead.grade), year)
  if (quoted?.valid && quoted.concession) {
    await tx.execute(sql`UPDATE campus.onboardings SET concession=${quoted.concession},
      concession_reason=${`${quoted.reason} (quotation ${quoted.number})`} WHERE id=${id}`)
    await leadEvent(
      tx,
      id,
      `Concession of ${rupees(quoted.concession)} from quotation ${quoted.number}`,
    )
  }
}

// Invited: create the case from the lead, issue the link and queue the invitation.
async function open(ctx: JobContext) {
  const { tx, instance } = ctx
  const id = instance.subjectId
  const s = await settingsOf(tx)
  const existing = await tx.execute(sql`SELECT reference FROM campus.onboardings WHERE id=${id}`)
  if (!existing.rowCount) await createCase(tx, id)
  const c = await caseOf(tx, id)
  await ctx.setFacts({ alwaysReview: s.alwaysReview, reference: c.reference })
  // The family is at the desk, so staff fill in the form with them; nothing is sent.
  if (c.origin === 'Desk')
    return `Case ${c.reference} opened at the desk. Staff fill in the form with the family.`
  if (c.origin === 'Enquiry') {
    // The family is filling in the form already, so there is no link to send.
    if (s.autoInvite) await scheduleReminders(ctx, s.reminderDays, instance.entry)
    return `Case ${c.reference} opened by the family from the reply to their enquiry`
  }
  if (!s.autoInvite)
    return `Case ${c.reference} created. Staff send the link: Copy link or Send link.`
  const sent = await queueMessage(tx, c, 'Invitation', 'invite:' + c.link_version)
  await scheduleReminders(ctx, s.reminderDays, instance.entry)
  return sent
    ? `Case ${c.reference} created and the link sent`
    : `Case ${c.reference} created. No channel could send the link, so it waits under Tasks → Needs sending.`
}

export async function scheduleReminders(
  ctx: Pick<JobContext, 'schedule'>,
  reminderDays: number[],
  entry: number,
) {
  for (const [i, d] of reminderDays.entries())
    await ctx.schedule(
      'onboarding.remind',
      { n: i + 1, entry },
      // A case that was opened again is reminded again.
      { key: `remind:${entry}:${i + 1}`, at: days(d), anyState: true },
    )
}

async function message(ctx: JobContext) {
  const c = await caseOf(ctx.tx, ctx.instance.subjectId)
  const purpose = String(ctx.args.purpose) as MessageKind
  let extra: Record<string, string> = {}
  if (purpose === 'Corrections') {
    const { rows } = await ctx.tx
      .execute(sql`SELECT r.name,d.reason FROM campus.onboarding_documents d
      JOIN campus.document_requirements r ON (r.school_id,r.id)=(d.school_id,d.requirement_id)
      WHERE d.onboarding_id=${c.id} AND d.status IN ('Rejected','Correction requested') ORDER BY r.position`)
    const note = String(ctx.instance.facts.correctionNote ?? '')
    extra = {
      items: [...rows.map((r) => `${r.name} (${r.reason})`), ...(note ? [note] : [])].join('; '),
    }
  }
  if (purpose === 'Cancelled') {
    const why = String(ctx.instance.facts.endReason ?? '').trim()
    extra = { reason: why && `Reason: ${why.replace(/\.$/, '')}.` }
  }
  const n = await queueMessage(ctx.tx, c, purpose, `${purpose}:${ctx.instance.entry}`, extra)
  if (n) await ctx.note('Message', `${purpose} message queued`, { purpose })
}

// Reminders keep going while the family still owes the form; they stop once it moves on.
async function remind(ctx: JobContext) {
  const c = await caseOf(ctx.tx, ctx.instance.subjectId)
  if (!['Invited', 'Collecting', 'Corrections'].includes(c.state)) return
  if (new Date(c.link_expires) <= new Date())
    return 'Reminder not sent: the link has expired. Resend the link.'
  if (await queueMessage(ctx.tx, c, 'Reminder', `remind:${ctx.args.entry ?? 1}:${ctx.args.n}`))
    return 'Reminder ' + String(ctx.args.n) + ' queued'
}

// The admission fee comes from an active fee plan for the class and year whose name says Admission.
// A plan for the student's own branch comes before one for every branch.
export async function quoteFee(tx: Tx, c: CaseRow) {
  const [plan] = (
    await tx.execute(sql`SELECT id,name FROM campus.fee_plans WHERE active AND year=${c.year} AND grade=${c.grade}
      AND (branch_id IS NULL OR branch_id=(SELECT e.branch_id FROM campus.enquiries e WHERE e.id=${c.lead_id}))
      AND name ILIKE '%admission%' ORDER BY branch_id IS NULL,lower(name) LIMIT 1`)
  ).rows
  let quote: Omit<FeeQuote, 'lines'> & {
    planId?: string
    lines: { name: string; amount: number; account?: string; gst?: number }[]
  }
  if (!plan) quote = { plan: null, lines: [], instalment: null, total: 0 }
  else {
    const { rows: items } = await tx.execute(
      sql`SELECT name,account,amount,gst FROM campus.fee_plan_items WHERE plan_id=${plan.id} ORDER BY line`,
    )
    const { rows: parts } = await tx.execute(
      sql`SELECT x.label,${exactShare} AS share FROM campus.fee_instalments x
        JOIN campus.fee_plans p ON (p.school_id,p.id)=(x.school_id,x.plan_id) WHERE x.plan_id=${plan.id} ORDER BY x.line`,
    )
    const shares = parts.map((p) => Number(p.share))
    const lines = items
      .map((i) => ({
        name: String(i.name),
        account: String(i.account),
        gst: Number(i.gst),
        amount: parts.length ? instalmentShare(Number(i.amount), shares, 0) : Number(i.amount),
      }))
      .filter((l) => l.amount > 0)
    quote = {
      plan: String(plan.name),
      planId: String(plan.id),
      lines,
      instalment: parts.length ? String(parts[0].label) : null,
      total: lines.reduce((sum, l) => sum + l.amount, 0),
    }
  }
  const net = Math.max(0, quote.total - Number(c.concession))
  await tx.execute(sql`UPDATE campus.onboardings SET fee_quote=${JSON.stringify(quote)}::jsonb,fee_net=${net},updated=now()
    WHERE id=${c.id}`)
  return { quote, net }
}
async function quote(ctx: JobContext) {
  const c = await caseOf(ctx.tx, ctx.instance.subjectId, true)
  const { quote: q, net } = await quoteFee(ctx.tx, c)
  await ctx.setFacts({ feeNet: net })
  await priceDeal(ctx.tx, c.lead_id, net)
  if (!q.plan) return `No admission fee plan for ${classTitle(c.grade)}. No payment is needed.`
  const quoted = await quotedFee(ctx.tx, c.lead_id, c.grade, c.year)
  const differs =
    quoted && quoted.admission - quoted.concession !== net
      ? `. Quotation ${quoted.number} said ${rupees(quoted.admission - quoted.concession)}${quoted.valid ? '' : ', and it has expired'}`
      : ''
  return `Admission fee ${rupees(net)}${c.concession ? ' after a concession of ' + rupees(Number(c.concession)) : ''}${differs}`
}
// A lead won without a value takes the admission fee, so Deals and Reports show what it brings in.
async function priceDeal(tx: Tx, lead: string, net: number) {
  if (net)
    await tx.execute(sql`UPDATE campus.deals SET amount=${net},revision=revision+1
      WHERE lead=${lead} AND stage='Won' AND amount=0`)
}
// The school approved the case. A family that started it from a reply wins its lead only now.
async function winApproved(tx: Tx, c: CaseRow) {
  if (c.origin !== 'Enquiry') return
  const won = await tx.execute(
    sql`SELECT FROM campus.deals WHERE lead=${c.lead_id} AND stage='Won'`,
  )
  if (won.rowCount) return
  await winLead(tx, c.lead_id)
  await priceDeal(tx, c.lead_id, Number(c.fee_net ?? 0))
}

// Somebody changed the branch after the fee was worked out.
async function requote(ctx: JobContext) {
  const { tx } = ctx
  const c = await caseOf(tx, ctx.instance.subjectId, true)
  const paid = await tx.execute(
    sql`SELECT 1 FROM campus.payment_orders WHERE onboarding_id=${c.id} AND status='Paid'`,
  )
  if (c.receipt_id || paid.rowCount) return 'Already paid, so the fee stays as it was'
  const summary = await quote(ctx)
  if (c.state === 'AwaitingPayment' && Number(c.fee_net ?? 0) !== Number(ctx.instance.facts.feeNet))
    await requestPayment(ctx)
  return summary
}

async function verify(ctx: JobContext) {
  const { school } = ctx
  const c = await caseOf(ctx.tx, ctx.instance.subjectId, true)
  if (!c.submitted) throw new Problem(409, 'The admission form has not been sent yet.')
  const run = await runChecks(ctx.tx, c, school)
  const { exceptions, manual } = await recordChecks(ctx.tx, c, run)
  const { open } = await refreshMatches(ctx.tx, c)
  for (const r of exceptions)
    await ctx.note('Check', `${r.kind}: ${r.detail}`, { result: r.result })
  const s = await settingsOf(ctx.tx)
  await ctx.setFacts({ alwaysReview: s.alwaysReview })
  // With several branches, somebody has to say which one before the student is made.
  const [{ undecided }] = (
    await ctx.tx.execute(
      sql`SELECT branch_id IS NULL AS undecided FROM campus.enquiries WHERE id=${c.lead_id}`,
    )
  ).rows
  if (undecided) await ctx.note('Check', 'Nobody has chosen the branch the student joins.')
  if (open) await ctx.note('Check', questions(open))
  const passed = !exceptions.length && !manual && !undecided && !open
  await ctx.raise(
    passed ? 'verification.passed' : 'verification.exceptions',
    { exceptions: exceptions.length, manual, questions: open },
    `verified:${c.id}:${c.round}`,
  )
  return passed
    ? 'All automated checks passed'
    : `For staff: ${[
        exceptions.length &&
          `${exceptions.length} check${exceptions.length === 1 ? '' : 's'} to look at`,
        manual && `${manual} document${manual === 1 ? '' : 's'} to verify`,
        open && `${open} question${open === 1 ? '' : 's'} about the family`,
        undecided && 'a branch to choose',
      ]
        .filter(Boolean)
        .join(', ')}`
}

// A payment order for the whole fee, held as an advance. One open order per case.
export async function requestPayment(ctx: JobContext, replace = false) {
  const { tx } = ctx
  const c = await caseOf(tx, ctx.instance.subjectId, true)
  await winApproved(tx, c)
  const net = Number(c.fee_net ?? 0)
  if (net <= 0) {
    await ctx.raise('payment.captured', { amount: 0 }, 'paid:none:' + c.id)
    return 'Nothing to pay'
  }
  // Paid at the office or online already: no new order.
  const [paid] = (
    await tx.execute(
      sql`SELECT 1 FROM campus.payment_orders WHERE onboarding_id=${c.id} AND status='Paid'`,
    )
  ).rows
  if (c.receipt_id || paid) return 'Already paid'
  const s = await settingsOf(tx)
  const gateway = await paymentGateway(tx)
  const [open] = (
    await tx.execute(sql`SELECT id,gateway,amount::float8,expires FROM campus.payment_orders
      WHERE onboarding_id=${c.id} AND status='Created'`)
  ).rows
  if (
    open &&
    (replace ||
      open.gateway !== gateway?.name ||
      Number(open.amount) !== net ||
      new Date(String(open.expires)) <= new Date())
  )
    await tx.execute(
      sql`UPDATE campus.payment_orders SET status='Failed',note='Order expired' WHERE id=${open.id}`,
    )
  else if (open) return 'Payment order already open'
  if (!gateway) {
    // The family's page asks them to pay at the office, where staff record it on the case.
    await queueMessage(tx, c, 'Payment', `payoffice:${c.id}:${net}`, {
      amount: rupees(net),
      due: pretty(days(s.paymentDays)),
    })
    return `${rupees(net)} to pay at the office. Online payment is off for this school`
  }
  const id = randomUUID()
  const order = await askGateway(() =>
    gateway.createOrder(net, id.replaceAll('-', ''), { id: c.id, phone: c.phone }),
  )
  const expires = days(s.paymentDays)
  await tx.execute(sql`INSERT INTO campus.payment_orders(school_id,id,gateway,gateway_order,gateway_session,amount,allocations,created_by,
      request_id,payload_hash,onboarding_id,expires)
    VALUES(campus.school_ctx(),${id},${gateway.name},${order.id},${order.session ?? null},${net},'[]'::jsonb,campus.user_ctx(),${randomUUID()},
      ${digest('onboarding payment', c.id, net)},${c.id},${expires.toISOString()}::timestamptz)`)
  await tx.execute(
    sql`UPDATE campus.onboardings SET payment_order_id=${id},updated=now() WHERE id=${c.id}`,
  )
  await queueMessage(tx, c, 'Payment', 'pay:' + id, { amount: rupees(net), due: pretty(expires) })
  for (const [i, d] of s.reminderDays.entries())
    if (d < s.paymentDays)
      await ctx.schedule(
        'onboarding.payReminder',
        { order: id, n: i + 1 },
        { key: `payremind:${id}:${i + 1}`, at: days(d) },
      )
  await ctx.schedule('onboarding.expireOrder', { order: id }, { key: 'expire:' + id, at: expires })
  return `Payment link for ${rupees(net)} made, valid until ${pretty(expires)}`
}
async function payReminder(ctx: JobContext) {
  const c = await caseOf(ctx.tx, ctx.instance.subjectId)
  const [o] = (
    await ctx.tx.execute(
      sql`SELECT amount::float8,expires FROM campus.payment_orders WHERE id=${String(ctx.args.order)} AND status='Created'`,
    )
  ).rows
  if (!o) return
  await queueMessage(ctx.tx, c, 'Payment', `payremind:${ctx.args.order}:${ctx.args.n}`, {
    amount: rupees(Number(o.amount)),
    due: pretty(String(o.expires)),
  })
  return 'Payment reminder queued'
}
async function expireOrder(ctx: JobContext) {
  const [o] = (
    await ctx.tx.execute(
      sql`SELECT status FROM campus.payment_orders WHERE id=${String(ctx.args.order)} FOR UPDATE`,
    )
  ).rows
  if (o?.status !== 'Created') return
  return 'Payment order expired. ' + (await requestPayment(ctx, true))
}

// The official student: enrolment, Student ID, guardians, section, the admission bill and the advance applied.
async function createStudent(ctx: JobContext) {
  const { tx } = ctx
  const c = await caseOf(tx, ctx.instance.subjectId, true)
  if (c.student_id) {
    await ctx.raise('student.created', { student: c.student_id }, 'student:' + c.id)
    return 'Student already created'
  }
  if (!c.submitted) throw new Problem(409, 'The admission form has not been sent yet.')
  const data = c.submitted as unknown as FamilyApplication
  const s = await settingsOf(tx)
  const [lead] = (
    await tx.execute(
      sql`SELECT stage,profile FROM campus.enquiries WHERE id=${c.lead_id} FOR UPDATE`,
    )
  ).rows
  if (!lead) throw new Problem(409, 'The lead no longer exists.')
  await winApproved(tx, c)
  const [earlier] = (
    await tx.execute(sql`SELECT x.id FROM campus.enrolments x WHERE x.enquiry_id=${c.lead_id}`)
  ).rows
  if (earlier)
    throw new Problem(409, 'This lead was admitted by hand. Link the student and move the case on.')
  const branch = await joiningBranch(tx, c.lead_id)
  // Another desk may have admitted this child or a brother or sister since the case was approved.
  const { open } = await refreshMatches(tx, c)
  if (open) {
    await moveTo(tx, ctx.instance, ctx.definition, 'Review', {
      summary: questions(open) + ' The student is created after that. A fee that was paid is kept.',
      kind: 'Check',
    })
    return 'Waiting for an answer from staff'
  }
  const main = mainGuardian(c)
  const profile = {
    ...((lead.profile ?? {}) as Record<string, unknown>),
    birthDate: data.student.birthDate,
    relationship: main.relationship,
    address: data.address,
    previousSchool: data.previousSchool.name,
  }
  // The CRM admission step: the enrolment's triggers create the student, guardian and annual enrolment.
  await tx.execute(sql`UPDATE campus.enquiries SET stage='Admitted',student=${data.student.name},guardian=${main.name},
    phone=${main.phone},grade=${c.grade},follow_up=NULL,lost_reason='',profile=${JSON.stringify(profile)}::jsonb,
    version=version+1,updated=now() WHERE id=${c.lead_id}`)
  if (main.email)
    await tx.execute(sql`UPDATE campus.contacts SET email=${main.email} WHERE lead=${c.lead_id}`)
  const student = c.returning_student
    ? await returningStudent(tx, c)
    : await newStudent(tx, c, main.phone)
  let studentNumber = student.number
  if (!studentNumber) {
    const [n] = (
      await tx.execute(sql`SELECT campus.next_number('student',${s.idPrefix},${c.year}) AS n`)
    ).rows
    studentNumber = `${s.idPrefix}-${c.year}-${pad(Number(n.n), s.idDigits)}`
    await tx.execute(
      sql`UPDATE campus.students SET student_number=${studentNumber},version=version+1 WHERE id=${student.id}`,
    )
  }
  // What the family wrote on the form goes on the student's record. A child who comes back keeps the rest.
  await addStudentDetails(
    tx,
    student.id,
    {
      gender: data.student.gender === 'Prefer not to say' ? '' : data.student.gender,
      bloodGroup: student.details.bloodGroup,
      address: data.address,
      category: student.details.category,
      medicalNotes: data.medical || student.details.medicalNotes,
    },
    student.details.own,
  )
  // A form sent before both names were asked for has only what its guardians say.
  const parents = data.parents ?? namesFrom(data.guardians)
  if (parents.mother !== null)
    await tx.execute(
      sql`UPDATE campus.students SET mother_name=${parents.mother} WHERE id=${student.id}`,
    )
  if (parents.father !== null)
    await tx.execute(
      sql`UPDATE campus.students SET father_name=${parents.father} WHERE id=${student.id}`,
    )
  // Staff checked the documents, and each parent joins the record the school has for them.
  for (const name of await linkParents(tx, c, student.id))
    await ctx.note(
      'Action',
      `${name} is linked, but this parent's access was revoked before. Restore it on the student record if that is right.`,
    )
  // The section staff chose, while it still has room; otherwise the emptiest one with room.
  const [section] = (
    await tx.execute(sql`SELECT s.id,campus.section_label(s.name,s.branch_id) AS name,coalesce(max(p.roll),0)+1 AS roll FROM campus.sections s
      LEFT JOIN campus.placements p ON (p.school_id,p.section_id)=(s.school_id,s.id)
      WHERE s.year=${c.year} AND s.grade=${c.grade} AND s.branch_id=${branch}
      GROUP BY s.id,s.branch_id,s.capacity,s.name HAVING count(p.*)<s.capacity
      ORDER BY s.id IS NOT DISTINCT FROM ${c.section_id}::uuid DESC,count(p.*),s.name LIMIT 1`)
  ).rows
  if (c.section_id && section && section.id !== c.section_id)
    await ctx.note(
      'Action',
      `The chosen section is full, so the student joins section ${String(section.name)}.`,
    )
  let placed = ''
  if (student.placed) placed = ' in the section from before'
  else if (section)
    try {
      await tx.transaction(async (sp) => {
        await placeStudent(sp, student.annual, {
          sectionId: String(section.id),
          roll: Number(section.roll),
          version: 0,
        })
      })
      placed = ' and placed in a section'
    } catch (err) {
      await ctx.note(
        'Action',
        'Could not place the student in a section: ' +
          (err instanceof Problem ? err.message : 'try by hand'),
      )
    }
  else
    await ctx.note(
      'Action',
      `No section for ${classTitle(c.grade)} in ${c.year} has room. Place the student by hand.`,
    )
  if (c.application_id)
    await tx.execute(sql`UPDATE campus.applications SET status='Admitted',enquiry_id=${c.lead_id},version=version+1,updated=now()
      WHERE id=${c.application_id} AND status<>'Admitted'`)
  const receipt = await billAdmission(tx, c, student.id, student.annual)
  await tx.execute(sql`UPDATE campus.onboardings SET student_id=${student.id},student_number=${studentNumber},
    admission_no=${student.admissionNo},version=version+1,updated=now() WHERE id=${c.id}`)
  await leadEvent(
    tx,
    c.lead_id,
    (c.returning_student ? 'Readmitted · ' : 'Admitted through onboarding · ') + studentNumber,
  )
  await ctx.setFacts({ studentNumber, receipt })
  await ctx.raise('student.created', { student: student.id, studentNumber }, 'student:' + c.id)
  return `Student ${studentNumber} ${c.returning_student ? 'readmitted' : 'created'}${placed}`
}

type Made = {
  id: string
  annual: string
  number: string | null
  admissionNo: number
  placed: boolean
  details: {
    bloodGroup: StudentDetails['bloodGroup']
    category: StudentDetails['category']
    medicalNotes: string
    own: string | null
  }
}
const blank: Made['details'] = { bloodGroup: '', category: '', medicalNotes: '', own: null }
// The CRM admission step: the enrolment's triggers create the student and the annual enrolment, and use
// the parent the school has when staff or the family confirmed them.
async function newStudent(tx: Tx, c: CaseRow, phone: string): Promise<Made> {
  await tx.execute(sql`UPDATE campus.enquiries SET known_parent=(SELECT m.guardian_id FROM campus.onboarding_matches m
      WHERE m.onboarding_id=${c.id} AND m.kind='Parent' AND m.phone=${phone} LIMIT 1) WHERE id=${c.lead_id}`)
  const [enrolment] = (
    await tx.execute(sql`INSERT INTO campus.enrolments(school_id,enquiry_id,grade) VALUES(campus.school_ctx(),${c.lead_id},${c.grade})
      RETURNING id,admission_no`)
  ).rows
  const [student] = (
    await tx.execute(sql`SELECT s.id,a.id AS annual FROM campus.students s
      JOIN campus.annual_enrolments a ON (a.school_id,a.student_id)=(s.school_id,s.id)
      WHERE s.origin_enrolment_id=${enrolment.id}`)
  ).rows
  return {
    id: String(student.id),
    annual: String(student.annual),
    number: null,
    admissionNo: Number(enrolment.admission_no),
    placed: false,
    details: blank,
  }
}
// A child who left continues under the student record, Student ID and admission number they had.
async function returningStudent(tx: Tx, c: CaseRow): Promise<Made> {
  const [left] = (
    await tx.execute(
      sql`SELECT FROM campus.student_withdrawals WHERE student_id=${c.returning_student}`,
    )
  ).rows
  if (!left) throw new Problem(409, 'This student is already back at the school. Cancel this case.')
  const [{ annual }] = (
    await tx.execute(sql`SELECT campus.readmit_student(${c.id}::uuid) AS annual`)
  ).rows
  const [s] = (
    await tx.execute(sql`SELECT s.id,s.student_number AS number,x.admission_no,s.own_admission_no AS own,
        d.blood_group,d.category,d.medical_notes,
        EXISTS(SELECT FROM campus.placements p WHERE p.enrolment_id=${annual}) AS placed
      FROM campus.students s JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
      CROSS JOIN LATERAL campus.student_record_details(s.id) d WHERE s.id=${c.returning_student}`)
  ).rows
  return {
    id: String(s.id),
    annual: String(annual),
    number: s.number ? String(s.number) : null,
    admissionNo: Number(s.admission_no),
    placed: !!s.placed,
    details: {
      bloodGroup: s.blood_group,
      category: s.category,
      medicalNotes: s.medical_notes,
      own: s.own,
    } as Made['details'],
  }
}

// Bills the quoted admission fee and pays it from the advance taken online.
async function billAdmission(tx: Tx, c: CaseRow, studentId: string, annual: string) {
  const q = c.fee_quote
  if (!q?.planId || !q.total) return ''
  await lockLedger(tx)
  const posted = await schoolToday(tx)
  await chargeStudents(tx, {
    requestId: c.id,
    hash: digest('onboarding bill', c.id),
    label: q.instalment ?? 'Admission',
    posted,
    due: posted,
    memo: (q.plan ?? 'Admission') + ' · ' + c.reference,
    planId: q.planId,
    pupils: [
      {
        id: annual,
        studentId,
        items: q.lines.map((l) => ({
          name: l.name,
          account: String(l.account),
          amount: l.amount,
          gst: l.gst,
        })),
        goods: await planGoods(tx, q.planId),
      },
    ],
  })
  const [bill] = (
    await tx.execute(sql`SELECT b.id,b.branch_id,v.voucher FROM campus.fee_bills b
      JOIN LATERAL (SELECT e.voucher FROM campus.journal_entries e
        WHERE (e.school_id,e.id)=(b.school_id,b.entry_id)) v ON true
      WHERE b.enrolment_id=${annual} AND b.plan_id=${q.planId} AND b.cancel_entry IS NULL ORDER BY b.issued DESC LIMIT 1`)
  ).rows
  if (Number(c.concession)) {
    const amount = Math.min(Number(c.concession), q.total)
    const entry = await post(tx, {
      kind: 'Concession',
      posted,
      memo: `${bill.voucher} · ${c.concession_reason}`.slice(0, 300),
      branch: bill.branch_id as string | null,
      lines: [
        { account: concessions, debit: amount },
        { account: receivable, credit: amount, student: studentId },
      ],
    })
    await tx.execute(sql`INSERT INTO campus.fee_payments(school_id,id,bill_id,kind,method,reference,posted,amount,entry_id)
      VALUES(campus.school_ctx(),${randomUUID()},${bill.id},'Concession',NULL,'',${posted},${amount},${entry})`)
  }
  const [paid] = // The online payment, or the fee received at the office.
    (
      await tx.execute(sql`SELECT coalesce(o.gateway_payment,r.reference) AS gateway_payment,r.method,r.id AS receipt,
        r.advance::float8,r.advance_applied::float8,r.advance_refunded::float8,
        e.voucher
      FROM campus.fee_receipts r
      JOIN campus.journal_entries e ON (e.school_id,e.id)=(r.school_id,r.entry_id)
      LEFT JOIN campus.payment_orders o ON (o.school_id,o.receipt_id)=(r.school_id,r.id)
      WHERE r.reversal_entry IS NULL AND ((o.onboarding_id=${c.id} AND o.status='Paid') OR r.id=${c.receipt_id ?? null}::uuid)
      ORDER BY r.posted DESC LIMIT 1 FOR UPDATE OF r`)
    ).rows
  if (!paid) return ''
  const [due] = (
    await tx.execute(
      sql`SELECT outstanding::float8 FROM campus.fee_balances WHERE bill_id=${bill.id}`,
    )
  ).rows
  const amount = Math.min(
    Number(paid.advance) - Number(paid.advance_applied) - Number(paid.advance_refunded),
    Number(due.outstanding),
  )
  if (amount > 0) {
    const entry = await post(tx, {
      kind: 'Fee payment',
      posted,
      memo: `Advance applied · ${bill.voucher} · ${paid.gateway_payment}`.slice(0, 300),
      branch: bill.branch_id as string | null,
      lines: [
        { account: feeAdvances, debit: amount },
        { account: receivable, credit: amount, student: studentId },
      ],
    })
    await tx.execute(sql`INSERT INTO campus.fee_payments(school_id,id,bill_id,kind,method,reference,posted,amount,entry_id,receipt_id)
      VALUES(campus.school_ctx(),${randomUUID()},${bill.id},'Payment',${String(paid.method)},${String(paid.gateway_payment)},${posted},${amount},
        ${entry},${paid.receipt})`)
    await tx.execute(
      sql`UPDATE campus.fee_receipts SET advance_applied=advance_applied+${amount} WHERE id=${paid.receipt}`,
    )
  }
  return String(paid.voucher)
}

// Activation: portal sign-ins, the digital ID card and the confirmation.
async function activate(ctx: JobContext) {
  const { tx, school } = ctx
  const c = await caseOf(tx, ctx.instance.subjectId, true)
  if (!c.student_id || !c.student_number)
    throw new Problem(409, 'The student has not been created.')
  const data = c.submitted as unknown as FamilyApplication
  const main = mainGuardian(c)
  const [guardian] = (
    await tx.execute(sql`SELECT g.id,g.name FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
      WHERE l.student_id=${c.student_id} AND g.phone=${main.phone} AND l.status='Verified'
        AND g.merged_into IS NULL ORDER BY EXISTS(SELECT FROM campus.portal_logins p WHERE (p.school_id,p.guardian_id)=(g.school_id,g.id)) DESC LIMIT 1`)
  ).rows
  const used = async (login: string, profile: string) => {
    const [m] = (
      await tx.execute(sql`SELECT profiles FROM campus.app_directory() WHERE login=${login}`)
    ).rows
    if (m && !(m.profiles as string[] | null)?.every((p) => p === profile))
      throw new Problem(409, `The sign-in ${login} is already used by someone else.`)
    return !!m
  }
  const created = Math.floor(Date.now() / 1000)
  // The family sees the ready-made password of a new sign-in behind a one-time link.
  const invite = (login: string, send: boolean) =>
    tx.execute(sql`INSERT INTO campus.account_activations(school_id,login,token_hash,onboarding_id,expires,created,send)
    VALUES(campus.school_ctx(),${login},${activationToken(school, login, created).hash},${c.id},
      now()+interval '14 days',to_timestamp(${created}),${send})
    ON CONFLICT(school_id,login) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires,created=excluded.created,used=NULL,
      send=excluded.send,tries=0
      WHERE ${!!c.returning_student}`)
  let newParent = false
  let parentLogin = ''
  if (guardian) {
    const [linked] = (
      await tx.execute(sql`SELECT login FROM campus.portal_logins WHERE guardian_id=${guardian.id}`)
    ).rows
    parentLogin = linked ? String(linked.login) : 'parent-' + c.reference.toLowerCase()
    if (!linked) {
      if (!(await used(parentLogin, 'Parent'))) {
        await tx.execute(
          sql`SELECT campus.save_staff(${parentLogin},${guardian.name},ARRAY['Parent'],true,NULL)`,
        )
        newParent = true
      }
      await tx.execute(sql`INSERT INTO campus.portal_logins(school_id,login,guardian_id,actor)
        VALUES(campus.school_ctx(),${parentLogin},${guardian.id},campus.user_ctx()) ON CONFLICT DO NOTHING`)
    }
  }
  const studentLogin = c.student_number.toLowerCase()
  if (!(await used(studentLogin, 'Student')))
    await tx.execute(
      sql`SELECT campus.save_staff(${studentLogin},${data.student.name},ARRAY['Student'],true,NULL)`,
    )
  await tx.execute(sql`INSERT INTO campus.portal_logins(school_id,login,student_id,actor)
    VALUES(campus.school_ctx(),${studentLogin},${c.student_id},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  // One message to a new parent covers the child. A parent who signs in already gets the child's alone.
  await invite(studentLogin, !newParent)
  if (newParent) await invite(parentLogin, true)
  const detailsLink = `{activation:${newParent ? parentLogin : studentLogin}}`
  const separate = (await messageRule(tx, 'Sign-in details')).enabled
  const today = await schoolToday(tx)
  const idCard = {
    school: await schoolName(tx),
    name: data.student.name,
    studentNumber: c.student_number,
    admissionNo: admissionNumber(Number(c.admission_no)),
    grade: classTitle(c.grade),
    year: c.year,
    guardianPhone: '••••••' + main.phone.slice(-4),
    issued: today,
  }
  await tx.execute(sql`UPDATE campus.onboardings SET id_card=${JSON.stringify(idCard)}::jsonb,version=version+1,updated=now()
    WHERE id=${c.id}`)
  await queueMessage(tx, c, 'Confirmation', 'confirmation', {
    student_id: c.student_number,
    admission_number: idCard.admissionNo,
    receipt: ctx.instance.facts.receipt ? `Receipt ${String(ctx.instance.facts.receipt)}.` : '',
    // The sign-in details have a message of their own, unless the school turned it off.
    sign_in: separate
      ? 'Your sign-in details follow in a separate message.'
      : `See your sign-in details at ${detailsLink} .`,
    password_link: detailsLink,
  })
  await ctx.raise(
    'accounts.activated',
    { parent: parentLogin, student: studentLogin },
    'activated:' + c.id,
  )
  return `Portal sign-ins ready (${parentLogin}, ${studentLogin}) and the ID card issued`
}

async function close(ctx: JobContext) {
  const { tx } = ctx
  const c = await caseOf(tx, ctx.instance.subjectId, true).catch(() => undefined)
  if (!c) return
  const state = ctx.instance.state
  if (state === 'Completed') {
    await tx.execute(
      sql`UPDATE campus.onboardings SET completed=coalesce(completed,now()),updated=now() WHERE id=${c.id}`,
    )
    await leadEvent(tx, c.lead_id, 'Onboarding completed · ' + c.student_number)
    return
  }
  await tx.execute(sql`UPDATE campus.payment_orders SET status='Failed',note='Order expired'
    WHERE onboarding_id=${c.id} AND status='Created'`)
  const reason = String(ctx.instance.facts.endReason ?? state)
  await tx.execute(
    sql`UPDATE campus.onboardings SET ended=${reason.slice(0, 200)},updated=now() WHERE id=${c.id}`,
  )
  await leadEvent(tx, c.lead_id, `Onboarding ${state.toLowerCase()} · ${reason}`)
  // However the case ended, its lead does not stay open with a won deal.
  await closeLead(tx, c.lead_id, reason)
}

// An overdue case alerts the counsellor who owns the lead.
async function escalate(ctx: JobContext) {
  const [owner] = (
    await ctx.tx
      .execute(sql`SELECT k.owner,e.school_id FROM campus.contacts k JOIN campus.enquiries e ON (e.school_id,e.id)=(k.school_id,k.lead)
      WHERE k.lead=${ctx.instance.subjectId}`)
  ).rows
  if (!owner) return
  const c = await caseOf(ctx.tx, ctx.instance.subjectId)
  await ctx.tx
    .execute(sql`SELECT campus.alert_staff(campus.school_ctx(),${owner.owner},'Escalated',${c.lead_id}::uuid,
    ${`Onboarding ${c.reference} is overdue at ${ctx.definition.states[ctx.instance.state]?.label ?? ctx.instance.state}`})`)
  return 'Lead owner alerted'
}

export function registerOnboarding() {
  registerWorkflow(onboardingDefinition, {
    onState: async (tx, instance, to) => {
      // A case starts collecting because the family saved something. The worker notes that a moment
      // later, and a new version then would refuse the form the family is about to send.
      const step = to === 'Collecting' ? 0 : 1
      await tx.execute(
        sql`UPDATE campus.onboardings SET state=${to},version=version+${step},updated=now() WHERE id=${instance.subjectId}`,
      )
    },
  })
  registerActions({
    'onboarding.open': open,
    'onboarding.message': message,
    'onboarding.remind': remind,
    'onboarding.quote': quote,
    'onboarding.requote': requote,
    'onboarding.verify': verify,
    'onboarding.requestPayment': (ctx) => requestPayment(ctx),
    'onboarding.payReminder': payReminder,
    'onboarding.expireOrder': expireOrder,
    'onboarding.createStudent': createStudent,
    'onboarding.activate': activate,
    'onboarding.close': close,
    'onboarding.escalate': escalate,
    'onboarding.note': async (ctx) => String(ctx.args.text ?? ''),
  })
}
