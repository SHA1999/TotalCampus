import { createHash, randomBytes } from 'node:crypto'
import { sql, type Tx } from '@campus/database'
import {
  admissionSettings,
  applicationAnswer,
  applicationCommand,
  applicationForm,
  applicationLookup,
  id as validId,
  slotCommand,
  type AdmissionForm,
  type ApplicationDesk,
  type ApplicationDetail,
  type ApplicationProgress,
  type ParentNames,
  type SubmittedApplication,
  type Source,
} from '@campus/contracts'
import { create, edit } from './admissions'
import { winLead } from './leadCase'
import { chooseParent, nameParents } from './onboarding/matches'
import { denied, invalid, member, missing, Problem } from './base'
import { checkPublicBranch, publicBranches } from './branches'
import { conflict } from './conflict'
import { schoolToday } from './ledger'

const hash = (code: string) => createHash('sha256').update(code).digest('hex')
// Easy to read aloud: no 0, O, 1 or I.
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const accessCode = () => [...randomBytes(8)].map((b) => alphabet[b % alphabet.length]).join('')
const reference = sql`'APP-'||a.year||'-'||a.number`

// Database errors raised by the public functions, as messages a family can act on.
const publicErrors: Record<string, Problem> = {
  P0001: new Problem(409, 'Applications are closed for this class.'),
  P0002: new Problem(409, 'This child already has an open application. Check its status instead.'),
  P0003: new Problem(404, 'No application matches this reference and access code.'),
  P0004: new Problem(409, 'This application cannot be changed now. Contact the school office.'),
}
async function publicStep<T>(op: () => Promise<T>) {
  try {
    return await op()
  } catch (err) {
    const code = (err as { cause?: { code?: string }; code?: string }).cause?.code
    if (code && publicErrors[code]) throw publicErrors[code]
    throw err
  }
}
const splitReference = (ref: string) => {
  const [, year, number] = ref.split('-')
  return [Number(year), Number(number)] as const
}

// Public: no session. The controller passes the school from the URL.
export async function admissionForm(tx: Tx, school: string): Promise<AdmissionForm> {
  const [form] = (await tx.execute(sql`SELECT * FROM campus.admission_form(${school})`)).rows
  if (!form) throw missing()
  return { ...form, branches: await publicBranches(tx, school) } as unknown as AdmissionForm
}

export async function submitApplication(
  tx: Tx,
  school: string,
  input: unknown,
): Promise<SubmittedApplication> {
  const f = applicationForm.parse(input)
  const [today] = (
    await tx.execute(sql`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS d`)
  ).rows
  if (f.birthDate > String(today.d) || f.birthDate < '1990-01-01')
    throw invalid('Enter the child’s date of birth.')
  await checkPublicBranch(tx, school, f.branch)
  const code = accessCode()
  const [saved] = await publicStep(
    async () =>
      (
        await tx.execute(
          sql`SELECT * FROM campus.submit_application(${school},${f.id},${JSON.stringify(f)}::jsonb,${hash(code)})`,
        )
      ).rows,
  )
  return { reference: `APP-${saved.year}-${saved.number}`, code, fee: Number(saved.fee) }
}

export async function applicationProgress(
  tx: Tx,
  school: string,
  input: unknown,
): Promise<ApplicationProgress> {
  const q = applicationLookup.parse(input)
  const [year, number] = splitReference(q.reference)
  const [row] = (
    await tx.execute(
      sql`SELECT * FROM campus.application_status(${school},${year},${number},${hash(q.code)})`,
    )
  ).rows
  if (!row) throw publicErrors.P0003
  return {
    reference: q.reference,
    student: String(row.student),
    grade: Number(row.grade),
    status: row.status,
    feeStatus: row.fee_status,
    fee: Number(row.fee),
    slot: row.slot_starts
      ? { kind: row.slot_kind, starts: String(row.slot_starts), place: String(row.slot_place) }
      : null,
    offerExpires: row.offer_expires ? String(row.offer_expires) : null,
    waitlist: row.waitlist === null ? null : Number(row.waitlist),
  } as ApplicationProgress
}

export async function answerApplication(tx: Tx, school: string, input: unknown) {
  const q = applicationAnswer.parse(input)
  const [year, number] = splitReference(q.reference)
  await publicStep(() =>
    tx.execute(
      sql`SELECT campus.answer_application(${school},${year},${number},${hash(q.code)},${q.answer})`,
    ),
  )
  return applicationProgress(tx, school, { reference: q.reference, code: q.code })
}

// Staff desk.
async function staff(tx: Tx, write = false) {
  const m = await member(tx)
  if (!(write ? m.permissions.crmWrite : m.permissions.crmRead)) throw denied()
  return m
}
const applicationFields = sql`a.id,${reference} AS reference,a.student,a.birth_date::text AS "birthDate",a.grade,
  a.guardian,a.relationship,a.phone,a.email,a.address,a.previous_school AS "previousSchool",
  a.previous_admission AS "previousAdmission",a.documents,a.note,a.status,a.fee_status AS "feeStatus",
  a.fee_reference AS "feeReference",a.slot_id AS "slotId",a.assessment,a.offer_expires::text AS "offerExpires",
  a.enquiry_id AS "enquiryId",
  coalesce((SELECT e.branch_id FROM campus.enquiries e WHERE (e.school_id,e.id)=(a.school_id,a.id)),a.branch_id) AS "branchId",a.version,a.created::text,
  CASE WHEN a.status='Waitlisted' THEN (SELECT count(*)::int FROM campus.applications w
    WHERE (w.school_id,w.year,w.grade)=(a.school_id,a.year,a.grade) AND w.status='Waitlisted'
      AND w.branch_id IS NOT DISTINCT FROM a.branch_id AND (w.created,w.id)<=(a.created,a.id)) END AS waitlist`

async function readSettings(tx: Tx) {
  const [row] = (
    await tx.execute(
      sql`SELECT open,year,grades,fee,instructions,version FROM campus.admission_settings`,
    )
  ).rows
  if (row) return row
  const [{ y }] = (
    await tx.execute(sql`SELECT extract(year FROM now() AT TIME ZONE 'Asia/Kolkata')::int+1 AS y`)
  ).rows
  return { open: false, year: Number(y), grades: [], fee: 0, instructions: '', version: 0 }
}

export async function applicationDesk(tx: Tx): Promise<ApplicationDesk> {
  const m = await staff(tx)
  const settings = await readSettings(tx)
  const { rows: slots } =
    await tx.execute(sql`SELECT t.id,t.kind,to_char(t.starts AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD"T"HH24:MI') AS starts,
      t.place,t.capacity,t.active,t.version,
      (SELECT count(*)::int FROM campus.applications a WHERE (a.school_id,a.slot_id)=(t.school_id,t.id)
        AND a.status NOT IN ('Declined','Rejected','Withdrawn')) AS booked
    FROM campus.admission_slots t ORDER BY t.starts,t.place,t.id`)
  const { rows: applications } = await tx.execute(
    sql`SELECT ${applicationFields} FROM campus.applications a WHERE a.year=${settings.year}
      ORDER BY a.created DESC,a.id LIMIT 1000`,
  )
  return {
    today: await schoolToday(tx),
    canWrite: m.permissions.crmWrite,
    settings,
    slots,
    applications,
  } as unknown as ApplicationDesk
}

export async function applicationDetail(tx: Tx, key: string): Promise<ApplicationDetail> {
  await staff(tx)
  const id = validId.parse(key).toLowerCase()
  const [row] = (
    await tx.execute(sql`SELECT ${applicationFields} FROM campus.applications a WHERE a.id=${id}`)
  ).rows
  if (!row) throw missing()
  const { rows: history } =
    await tx.execute(sql`SELECT e.action,d.name AS actor,e.created::text FROM campus.application_events e
      LEFT JOIN campus.directory() d ON d.login=e.actor
      WHERE e.application_id=${id} ORDER BY e.created DESC,e.id LIMIT 50`)
  const { rows: matches } = await tx.execute(
    sql`SELECT "studentId","admissionNo",name,grade,"leftOn"::text,reason FROM campus.returning_matches(${id})`,
  )
  return { ...row, history, matches } as unknown as ApplicationDetail
}

export async function saveAdmissionSettings(tx: Tx, input: unknown) {
  await staff(tx, true)
  const c = admissionSettings.parse(input)
  const grades = [...new Set(c.grades)].sort((x, y) => x - y)
  if (c.open && !grades.length)
    throw invalid('Choose at least one class before opening applications.')
  const old = await readSettings(tx)
  if (Number(old.version) !== c.version) throw conflict()
  const values = sql`${c.open},${c.year},${sql.param(grades)}::int[],${c.fee},${c.instructions}`
  if (c.version === 0)
    await tx.execute(sql`INSERT INTO campus.admission_settings(school_id,open,year,grades,fee,instructions)
      VALUES(campus.school_ctx(),${values})`)
  else
    await tx.execute(sql`UPDATE campus.admission_settings SET open=${c.open},year=${c.year},grades=${sql.param(grades)}::int[],
      fee=${c.fee},instructions=${c.instructions},version=version+1`)
  return readSettings(tx)
}

export async function saveSlot(tx: Tx, input: unknown) {
  await staff(tx, true)
  const c = slotCommand.parse(input)
  await tx.execute(sql`SELECT pg_advisory_xact_lock(22,hashtext(campus.school_ctx()))`)
  const [old] = (
    await tx.execute(sql`SELECT version,
      (SELECT count(*)::int FROM campus.applications a WHERE a.slot_id=t.id AND a.status NOT IN ('Declined','Rejected','Withdrawn')) AS booked
      FROM campus.admission_slots t WHERE id=${c.id}`)
  ).rows
  const starts = sql`(${c.starts}::timestamp AT TIME ZONE 'Asia/Kolkata')`
  if (!old) {
    if (c.version !== 0) throw conflict()
    const [{ ahead }] = (await tx.execute(sql`SELECT ${starts}>now() AS ahead`)).rows
    if (!ahead) throw invalid('Choose a date and time in the future for this slot.')
    await tx.execute(sql`INSERT INTO campus.admission_slots(school_id,id,kind,starts,place,capacity,active)
      VALUES(campus.school_ctx(),${c.id},${c.kind},${starts},${c.place},${c.capacity},${c.active})`)
    return { id: c.id }
  }
  if (Number(old.version) !== c.version) throw conflict()
  if (Number(old.booked) > c.capacity)
    throw new Problem(409, `${old.booked} applicants are already booked in this slot.`)
  await tx.execute(sql`UPDATE campus.admission_slots SET starts=${starts},place=${c.place},capacity=${c.capacity},
    active=${c.active},version=version+1 WHERE id=${c.id}`)
  return { id: c.id }
}

const allowedFrom: Record<string, string[]> = {
  slot: ['Submitted', 'Interview', 'Waitlisted'],
  assess: ['Submitted', 'Interview', 'Waitlisted', 'Offered'],
  offer: ['Submitted', 'Interview', 'Waitlisted'],
  waitlist: ['Submitted', 'Interview'],
  reject: ['Submitted', 'Interview', 'Waitlisted'],
  fee: ['Submitted', 'Interview', 'Waitlisted', 'Offered', 'Accepted'],
  admit: ['Accepted'],
}

export async function changeApplication(tx: Tx, key: string, input: unknown) {
  await staff(tx, true)
  const id = validId.parse(key).toLowerCase()
  const c = applicationCommand.parse(input)
  const [a] = (
    await tx.execute(sql`SELECT a.student,a.guardian,a.phone,a.email,a.grade,a.birth_date::text,a.relationship,a.previous_school,
      a.address,a.year,a.status,a.fee_status,a.version,${reference} AS reference
      FROM campus.applications a WHERE a.id=${id} FOR UPDATE`)
  ).rows
  if (!a) throw missing()
  if (Number(a.version) !== c.version) throw conflict()
  const status = String(a.status)
  const from =
    c.action === 'answer'
      ? c.answer === 'Withdrawn'
        ? ['Submitted', 'Interview', 'Waitlisted', 'Offered', 'Accepted']
        : ['Offered']
      : allowedFrom[c.action]
  if (!from.includes(status))
    throw new Problem(
      409,
      `This step is not available for an application that is ${status.toLowerCase()}.`,
    )
  const today = await schoolToday(tx)
  const set = (fields: ReturnType<typeof sql>, action: string) =>
    tx
      .execute(
        sql`UPDATE campus.applications SET ${fields},version=version+1,updated=now() WHERE id=${id}`,
      )
      .then(() =>
        tx.execute(sql`INSERT INTO campus.application_events(school_id,application_id,actor,action)
          VALUES(campus.school_ctx(),${id},campus.user_ctx(),${action})`),
      )
  switch (c.action) {
    case 'fee': {
      if (a.fee_status === 'Not required') throw invalid('This application has no fee.')
      if (c.feeStatus === 'Paid' && !c.reference)
        throw invalid('Enter the receipt or payment reference.')
      await set(
        sql`fee_status=${c.feeStatus},fee_reference=${c.reference}`,
        c.feeStatus === 'Due'
          ? 'Application fee marked as due'
          : `Application fee ${c.feeStatus.toLowerCase()}${c.reference ? ' (' + c.reference + ')' : ''}`,
      )
      break
    }
    case 'slot': {
      if (c.slotId) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(22,hashtext(campus.school_ctx()))`)
        const [slot] = (
          await tx.execute(sql`SELECT t.kind,t.capacity,t.active,t.starts>now() AS ahead,
            to_char(t.starts AT TIME ZONE 'Asia/Kolkata','DD Mon YYYY HH24:MI') AS label,
            (SELECT count(*)::int FROM campus.applications x WHERE x.slot_id=t.id AND x.id<>${id}
              AND x.status NOT IN ('Declined','Rejected','Withdrawn')) AS booked
            FROM campus.admission_slots t WHERE t.id=${c.slotId}`)
        ).rows
        if (!slot) throw missing()
        if (!slot.active || !slot.ahead) throw invalid('Choose an open slot in the future.')
        if (Number(slot.booked) >= Number(slot.capacity))
          throw new Problem(409, 'This slot is full.')
        await set(
          sql`slot_id=${c.slotId},status=CASE WHEN status='Submitted' THEN 'Interview' ELSE status END`,
          `${slot.kind} booked for ${slot.label}`,
        )
      } else await set(sql`slot_id=NULL`, 'Interview slot cleared')
      break
    }
    case 'assess':
      await set(sql`assessment=${c.assessment}`, 'Assessment notes updated')
      break
    case 'offer': {
      if (a.fee_status === 'Due')
        throw new Problem(409, 'Record the application fee before making an offer.')
      if (c.expires < today) throw invalid('The offer must be open until today or later.')
      await set(
        sql`status='Offered',offer_expires=${c.expires}`,
        `Offer made, open until ${c.expires}`,
      )
      break
    }
    case 'waitlist':
      await set(sql`status='Waitlisted'`, 'Added to the waitlist')
      break
    case 'reject':
      await set(sql`status='Rejected'`, 'Not offered a place: ' + c.reason)
      break
    case 'answer':
      await set(sql`status=${c.answer}`, `Staff recorded that the family ${c.answer.toLowerCase()}`)
      break
    case 'admit': {
      // Accepting the offer opens the family's admission case (same id as the lead and the
      // application). Documents, checks and the fee happen there; the case marks this
      // application Admitted when it creates the student.
      const [lead] = (await tx.execute(sql`SELECT stage FROM campus.enquiries WHERE id=${id}`)).rows
      if (!lead) throw new Problem(409, 'This application has no lead. Refresh and try again.')
      if (lead.stage === 'Admitted') throw new Problem(409, 'This family is already admitted.')
      await winLead(tx, id)
      await set(sql`status=status`, 'Admission case opened')
      return { id, case: id }
    }
  }
  return { id }
}

export type Admission = {
  id: string
  student: string
  guardian: string
  phone: string
  email: string
  grade: number
  birthDate: string
  relationship: string
  previousSchool: string
  address: string
  academicYear: string
  note: string
  source?: 'Website' | 'Walk-in'
  branchId?: string
  // The parent record the child joins, when the school already has this parent.
  knownParent?: string | null
  parents?: ParentNames
}
// The existing admission flow: an enquiry moved to Admitted creates the enrolment, the
// student and guardian records.
export async function admitFamily(tx: Tx, f: Admission) {
  const profile = {
    birthDate: f.birthDate,
    previousSchool: f.previousSchool,
    academicYear: f.academicYear,
    relationship: f.relationship,
    alternatePhone: '',
    city: '',
    address: f.address,
    temperature: 'Unrated' as const,
    campaign: '',
    interests: '',
  }
  const lead = {
    student: f.student,
    guardian: f.guardian,
    phone: f.phone,
    email: f.email,
    grade: f.grade,
    source: f.source ?? 'Website',
    ...(f.branchId ? { branchId: f.branchId } : {}),
    followUp: null,
    note: f.note,
    profile,
  }
  // An online application already has its lead, with the same id, which counsellors may have updated.
  const [existing] = (
    await tx.execute(sql`SELECT e.version,e.source,e.profile,e.note,c.email,c.revision
      FROM campus.enquiries e JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id) WHERE e.id=${f.id}`)
  ).rows
  if (existing) {
    await chooseParent(tx, f.id, f.knownParent)
    if (f.parents) await nameParents(tx, f.id, f.parents)
    await edit(
      tx,
      f.id,
      {
        ...lead,
        source: existing.source as Source,
        email: f.email || String(existing.email),
        note: String(existing.note),
        profile: { ...profile, ...(existing.profile as object) } as typeof profile,
        contactRevision: Number(existing.revision),
        stage: 'Admitted',
        version: Number(existing.version),
      },
      true,
    )
  } else {
    await create(tx, { ...lead, id: f.id, knownParent: f.knownParent })
    if (f.parents) await nameParents(tx, f.id, f.parents)
    await edit(tx, f.id, { ...lead, stage: 'Admitted', version: 1 }, true)
  }
  const [student] = (
    await tx.execute(sql`SELECT s.id FROM campus.enrolments x
      JOIN campus.students s ON (s.school_id,s.origin_enrolment_id)=(x.school_id,x.id) WHERE x.enquiry_id=${f.id}`)
  ).rows
  return student ? String(student.id) : null
}
