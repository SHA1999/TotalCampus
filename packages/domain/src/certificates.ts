import { sql, type Tx } from '@campus/database'
import {
  cancelCertificate,
  certificateCommand,
  id as validId,
  withdrawalCommand,
  type CertificateDesk,
} from '@campus/contracts'
import { invalid, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { schoolToday } from './ledger'

// Certificate numbers and withdrawals in one school are written one at a time.
const lock = (tx: Tx) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(24,hashtext(campus.school_ctx()))`)
const admissionNo = sql`'TC-'||lpad(x.admission_no::text,greatest(4,length(x.admission_no::text)),'0')`
const studentRows = sql`SELECT s.id,s.name,${admissionNo} AS "admissionNo",a.grade,a.year,c.name AS section,
    c.id AS "sectionId",q.roll,x.enrolled::text AS admitted,
    coalesce(campus.student_record_birth_date(s.id)::text,'') AS "birthDate",
    w.left_on::text AS "leftOn",w.reason,w.conduct,
    coalesce((SELECT g.phone FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
      WHERE (l.school_id,l.student_id)=(s.school_id,s.id) AND l.status<>'Revoked' AND g.phone<>''
      ORDER BY l.status='Verified' DESC,g.name LIMIT 1),'') AS "guardianPhone",
    (SELECT coalesce(array_agg(g.name||' ('||l.relationship||')' ORDER BY g.name),'{}') FROM campus.student_guardians l
      JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
      WHERE (l.school_id,l.student_id)=(s.school_id,s.id) AND l.status<>'Revoked') AS guardians,
    (SELECT coalesce(sum(b.outstanding),0)::float8 FROM campus.fee_balances b
      WHERE (b.school_id,b.student_id)=(s.school_id,s.id)) AS dues
  FROM campus.students s JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
  LEFT JOIN LATERAL (SELECT * FROM campus.annual_enrolments y WHERE (y.school_id,y.student_id)=(s.school_id,s.id)
    ORDER BY y.active DESC,y.year DESC NULLS FIRST LIMIT 1) a ON true
  LEFT JOIN campus.placements q ON (q.school_id,q.enrolment_id)=(a.school_id,a.id)
  LEFT JOIN campus.sections c ON (c.school_id,c.id)=(q.school_id,q.section_id)
  LEFT JOIN campus.student_withdrawals w ON (w.school_id,w.student_id)=(s.school_id,s.id)`
const serial = sql`CASE c.kind WHEN 'Transfer' THEN 'TC/' ELSE 'BC/' END||extract(year FROM c.issued)||'/'||lpad(c.number::text,4,'0')`

export async function certificateDesk(tx: Tx): Promise<CertificateDesk> {
  await requireAccess(tx, 'manageAcademics')
  const { rows: students } = await tx.execute(
    sql`SELECT * FROM (${studentRows}) s ORDER BY "leftOn" IS NOT NULL,grade NULLS LAST,section NULLS LAST,roll NULLS LAST,name,id`,
  )
  const { rows: certificates } =
    await tx.execute(sql`SELECT c.id,c.student_id AS "studentId",c.kind,${serial} AS serial,c.purpose,c.issued::text,
      c.details,c.cancelled,c.cancel_reason AS "cancelReason",c.version
    FROM campus.certificates c ORDER BY c.issued DESC,c.kind,c.number DESC LIMIT 500`)
  const [school] = (await tx.execute(sql`SELECT name FROM campus.schools`)).rows
  return {
    today: await schoolToday(tx),
    school: String(school?.name ?? ''),
    students,
    certificates,
  } as unknown as CertificateDesk
}

async function readStudent(tx: Tx, id: string) {
  const [s] = (await tx.execute(sql`SELECT * FROM (${studentRows}) s WHERE id=${id}`)).rows
  if (!s) throw missing()
  return s
}

export async function withdrawStudent(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = withdrawalCommand.parse(input)
  await lock(tx)
  const s = await readStudent(tx, c.studentId)
  if (s.leftOn) {
    // The same request sent again changes nothing.
    if (s.leftOn === c.leftOn && s.reason === c.reason && s.conduct === c.conduct)
      return { id: c.studentId }
    throw new Problem(409, 'This student has already left the school.')
  }
  const today = await schoolToday(tx)
  if (c.leftOn > today) throw invalid('The last day cannot be in the future.')
  if (c.leftOn < String(s.admitted)) throw invalid('The last day cannot be before admission.')
  const [annual] = (
    await tx.execute(
      sql`SELECT id,year FROM campus.annual_enrolments WHERE student_id=${c.studentId} AND active FOR UPDATE`,
    )
  ).rows
  if (annual && annual.year === null)
    throw new Problem(
      409,
      'Place this student in a section for the current year before recording that they left.',
    )
  await tx.execute(sql`INSERT INTO campus.student_withdrawals(school_id,student_id,left_on,reason,conduct,actor)
    VALUES(campus.school_ctx(),${c.studentId},${c.leftOn},${c.reason},${c.conduct},campus.user_ctx())`)
  if (annual)
    await tx.execute(
      sql`UPDATE campus.annual_enrolments SET active=false WHERE id=${annual.id} AND active`,
    )
  // A student who leaves gives up their bus seat and hostel bed on the last day.
  await tx.execute(sql`UPDATE campus.service_members SET ends=greatest(starts,${c.leftOn}::date),version=version+1
    WHERE student_id=${c.studentId} AND ends IS NULL`)
  return { id: c.studentId }
}

export async function issueCertificate(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = certificateCommand.parse(input)
  await lock(tx)
  const [old] = (
    await tx.execute(
      sql`SELECT student_id AS "studentId",kind,purpose FROM campus.certificates WHERE id=${c.id}`,
    )
  ).rows
  if (old) {
    if (old.studentId === c.studentId && old.kind === c.kind && old.purpose === c.purpose)
      return { id: c.id }
    throw new Problem(409, 'This request ID is already in use.')
  }
  const s = await readStudent(tx, c.studentId)
  const [school] = (await tx.execute(sql`SELECT name FROM campus.schools`)).rows
  const details: Record<string, unknown> = {
    school: school?.name ?? '',
    student: s.name,
    admissionNo: s.admissionNo,
    birthDate: s.birthDate,
    grade: s.grade,
    section: s.section,
    year: s.year,
    guardians: s.guardians,
    admitted: s.admitted,
  }
  if (c.kind === 'Bonafide') {
    if (s.leftOn) throw new Problem(409, 'A bonafide certificate is only for a current student.')
  } else {
    if (!s.leftOn)
      throw new Problem(409, 'Record that the student left before issuing a transfer certificate.')
    if (Number(s.dues) > 0)
      throw new Problem(
        409,
        `Clear the outstanding fees of ₹${(Number(s.dues) / 100).toLocaleString('en-IN')} before issuing a transfer certificate.`,
      )
    const live = await tx.execute(
      sql`SELECT 1 FROM campus.certificates WHERE student_id=${c.studentId} AND kind='Transfer' AND NOT cancelled`,
    )
    if (live.rowCount)
      throw new Problem(
        409,
        'This student already has a transfer certificate. Cancel it to issue a new one.',
      )
    Object.assign(details, { leftOn: s.leftOn, reason: s.reason, conduct: s.conduct, dues: 0 })
  }
  await tx.execute(sql`INSERT INTO campus.certificates(school_id,id,student_id,kind,number,purpose,issued,details,actor)
    SELECT campus.school_ctx(),${c.id},${c.studentId},${c.kind},coalesce(max(number),0)+1,${c.purpose},
      (now() AT TIME ZONE 'Asia/Kolkata')::date,${JSON.stringify(details)}::jsonb,campus.user_ctx()
    FROM campus.certificates WHERE kind=${c.kind}`)
  return { id: c.id }
}

export async function voidCertificate(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key).toLowerCase()
  const c = cancelCertificate.parse(input)
  const updated =
    await tx.execute(sql`UPDATE campus.certificates SET cancelled=true,cancel_reason=${c.reason},
    version=version+1 WHERE id=${id} AND version=${c.version} AND NOT cancelled`)
  if (!updated.rowCount) {
    const exists = await tx.execute(sql`SELECT 1 FROM campus.certificates WHERE id=${id}`)
    throw exists.rowCount ? conflict() : missing()
  }
  return { id }
}
