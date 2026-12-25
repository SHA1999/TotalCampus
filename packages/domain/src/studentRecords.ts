import { createHash, randomInt, randomUUID } from 'node:crypto'
import { sql, type Tx } from '@campus/database'
import {
  findQuery,
  joinGuardians,
  id as validId,
  studentRecordCommand,
  type GuardianOption,
  type RepeatedGuardian,
  type StudentDetails,
  type StudentRecord,
  type StudentRecordCommand,
  type GuardianRecord,
} from '@campus/contracts'
import { conflict } from './conflict'
import { schoolProfile } from './schoolProfile'
import { activationUrl } from './onboarding/family'
import { activationToken } from './onboarding/links'
import { lockMatching, siblingsOf } from './onboarding/matches'
import { invalid, missing, Problem, requireAccess } from './base'

// Two students of a school cannot have the same number, whether it is their own or the app's.
export async function checkOwnNumber(tx: Tx, number: string, student: string | null) {
  const taken = await tx.execute(sql`SELECT 1 FROM campus.students
    WHERE own_admission_no=${number} AND id IS DISTINCT FROM ${student}::uuid`)
  if (taken.rowCount) throw new Problem(409, `Another student has admission number ${number}.`)
}

// Fills in what the office knows about a student who has just been added.
export async function addStudentDetails(tx: Tx, id: string, d: StudentDetails, own: string | null) {
  if (own) await checkOwnNumber(tx, own, id)
  const saved =
    await tx.execute(sql`UPDATE campus.students SET own_admission_no=${own},gender=${d.gender},blood_group=${d.bloodGroup},
      address=${d.address},category=${d.category},medical_notes=${d.medicalNotes} WHERE id=${id}`)
  if (!saved.rowCount) throw missing()
}

async function readRecord(tx: Tx, id: string): Promise<StudentRecord> {
  const [row] = (
    await tx.execute(sql`SELECT s.id,s.name,coalesce(campus.student_record_birth_date(s.id)::text,'') AS "birthDate",s.version,
      (SELECT login FROM campus.portal_logins p WHERE p.student_id=s.id) AS login,
      (SELECT o.lead_id FROM campus.onboardings o WHERE o.student_id=s.id AND campus.onboarding_staff() ORDER BY o.created DESC LIMIT 1) AS "admissionCase",
      campus.admission_label(x.admission_no,s.own_admission_no) AS "admissionNo",s.own_admission_no AS "ownAdmissionNo",
      d.gender,d.blood_group AS "bloodGroup",d.address,d.category,d.medical_notes AS "medicalNotes"
      FROM campus.students s JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
      CROSS JOIN LATERAL campus.student_record_details(s.id) d WHERE s.id=${id}`)
  ).rows
  if (!row) throw missing()
  const { gender, bloodGroup, address, category, medicalNotes, ...student } = row
  const details = { gender, bloodGroup, address, category, medicalNotes }
  const { rows: guardians } =
    await tx.execute(sql`SELECT g.id,g.name,g.phone,g.email,g.version,l.relationship,l.status,l.version AS "linkVersion",
    (SELECT count(*)::int FROM campus.student_guardians other WHERE (other.school_id,other.guardian_id)=(g.school_id,g.id)) AS "studentCount",
    (SELECT login FROM campus.portal_logins p WHERE p.guardian_id=g.id) AS login
    FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
    WHERE l.student_id=${id} AND g.merged_into IS NULL ORDER BY g.name,g.id`)
  // Links are made again from when they were issued, so none is stored.
  const { rows: open } =
    await tx.execute(sql`SELECT campus.school_ctx() AS school,guardian_id,login,issued::float8,ends::text
      FROM campus.open_invites(${id})`)
  const invites = new Map(
    open.map((x) => {
      const { token } = activationToken(String(x.school), String(x.login), Number(x.issued))
      return [x.guardian_id, { link: activationUrl(String(x.school), token), ends: String(x.ends) }]
    }),
  )
  return {
    ...student,
    details,
    guardians: guardians.map((x) => ({ ...x, invite: invites.get(x.id) ?? null })),
    siblings: await siblingsOf(tx, id),
  } as unknown as StudentRecord
}

export async function studentRecord(tx: Tx, key: string) {
  await requireAccess(tx, 'manageAcademics')
  return readRecord(tx, validId.parse(key))
}

async function linkPortal(
  tx: Tx,
  id: string,
  c: Extract<StudentRecordCommand, { action: 'portal' }>,
) {
  const record = await readRecord(tx, id)
  const guardian = record.guardians.find((g) => g.id === c.guardianId)
  if (c.guardianId && !guardian) throw missing()
  const target = guardian ?? record
  if (target.login !== c.current) throw conflict()
  if (c.login && guardian && guardian.status !== 'Verified')
    throw new Problem(409, 'Verify this guardian before linking a sign-in.')
  if (target.login)
    await tx.execute(sql`DELETE FROM campus.portal_logins WHERE login=${target.login}`)
  if (c.login) {
    const role = guardian ? 'Parent' : 'Student'
    const ready = await tx.execute(
      sql`SELECT 1 FROM campus.portal_candidates() WHERE login=${c.login} AND role=${role}`,
    )
    if (!ready.rowCount) throw invalid(`Choose an active sign-in with the ${role} role.`)
    const linked =
      await tx.execute(sql`INSERT INTO campus.portal_logins(school_id,login,guardian_id,student_id,actor)
        VALUES(campus.school_ctx(),${c.login},${c.guardianId},${guardian ? null : id},campus.user_ctx()) ON CONFLICT DO NOTHING`)
    if (!linked.rowCount) throw new Problem(409, 'This sign-in is already linked to someone else.')
  }
  return { guardianId: c.guardianId, version: guardian?.linkVersion ?? record.version }
}

// The other parent gets a sign-in of their own. Nobody at the school sees or chooses the password.
async function inviteParent(tx: Tx, id: string, guardianId: string) {
  const record = await readRecord(tx, id)
  const guardian: GuardianRecord | undefined = record.guardians.find((g) => g.id === guardianId)
  if (!guardian) throw missing()
  if (guardian.status !== 'Verified')
    throw new Problem(409, 'Verify this guardian before inviting them.')
  const [{ school }] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows
  const issued = Math.floor(Date.now() / 1000)
  const done = { guardianId, version: guardian.linkVersion }
  const hash = (login: string) => activationToken(String(school), login, issued).hash
  if (guardian.login) {
    const [{ ok }] = (
      await tx.execute(
        sql`SELECT campus.renew_invite(${guardianId},${hash(guardian.login)},to_timestamp(${issued})) AS ok`,
      )
    ).rows
    if (!ok) throw new Problem(409, 'This guardian already has a sign-in.')
    return done
  }
  for (let attempt = 0; attempt < 10; attempt++) {
    const login = 'parent-' + randomInt(100000, 1000000)
    const [{ ok }] = (
      await tx.execute(
        sql`SELECT campus.invite_parent(${guardianId},${login},${hash(login)},to_timestamp(${issued})) AS ok`,
      )
    ).rows
    if (ok) return done
  }
  throw new Problem(503, 'The invitation could not be made. Try again.')
}

async function applyRecordCommand(tx: Tx, id: string, c: StudentRecordCommand) {
  switch (c.action) {
    case 'student': {
      if (c.birthDate) {
        const [date] = (await tx.execute(sql`SELECT CURRENT_DATE::text AS today`)).rows
        if (c.birthDate < '0001-01-01' || c.birthDate > String(date.today))
          throw invalid('Enter a valid birth date on or before today.')
      }
      const own = c.ownAdmissionNo
      if (own) {
        const { ownAdmissionNumbers } = await schoolProfile(tx)
        const same = await tx.execute(
          sql`SELECT 1 FROM campus.students WHERE id=${id} AND own_admission_no=${own}`,
        )
        if (!ownAdmissionNumbers && !same.rowCount)
          throw invalid('Turn on the school’s own admission numbers under School profile first.')
        await checkOwnNumber(tx, own, id)
      }
      const d = c.details
      const updated =
        await tx.execute(sql`UPDATE campus.students SET name=${c.name},birth_date=${c.birthDate || null}::date,
          ${d ? sql`gender=${d.gender},blood_group=${d.bloodGroup},address=${d.address},category=${d.category},medical_notes=${d.medicalNotes},` : sql``}
          ${own === undefined ? sql`` : sql`own_admission_no=${own},`}version=version+1
        WHERE id=${id} AND version=${c.version} RETURNING version`)
      if (!updated.rowCount) throw conflict()
      return { guardianId: null, version: c.version + 1 }
    }
    case 'create': {
      const guardianId = randomUUID()
      await tx.execute(sql`INSERT INTO campus.guardians(school_id,id,name,phone,email)
        VALUES(campus.school_ctx(),${guardianId},${c.name},${c.phone},${c.email})`)
      await tx.execute(sql`INSERT INTO campus.student_guardians(school_id,student_id,guardian_id,relationship,status)
        VALUES(campus.school_ctx(),${id},${guardianId},${c.relationship},'Pending')`)
      return { guardianId, version: 1 }
    }
    case 'link': {
      const guardian = await tx.execute(
        sql`SELECT 1 FROM campus.guardians WHERE id=${c.guardianId} AND merged_into IS NULL`,
      )
      if (!guardian.rowCount) throw missing()
      const linked =
        await tx.execute(sql`INSERT INTO campus.student_guardians(school_id,student_id,guardian_id,relationship,status)
        VALUES(campus.school_ctx(),${id},${c.guardianId},${c.relationship},'Pending') ON CONFLICT DO NOTHING RETURNING version`)
      if (!linked.rowCount)
        throw new Problem(409, 'This guardian is already linked to the student.')
      return { guardianId: c.guardianId, version: 1 }
    }
    case 'guardian': {
      const linked = await tx.execute(
        sql`SELECT 1 FROM campus.student_guardians WHERE student_id=${id} AND guardian_id=${c.guardianId}`,
      )
      if (!linked.rowCount) throw missing()
      const updated =
        await tx.execute(sql`UPDATE campus.guardians SET name=${c.name},phone=${c.phone},email=${c.email},version=version+1
        WHERE id=${c.guardianId} AND version=${c.version} RETURNING version`)
      if (!updated.rowCount) throw conflict()
      return { guardianId: c.guardianId, version: c.version + 1 }
    }
    case 'relationship': {
      const [link] = (
        await tx.execute(
          sql`SELECT relationship,status,version FROM campus.student_guardians WHERE student_id=${id} AND guardian_id=${c.guardianId}`,
        )
      ).rows
      if (!link) throw missing()
      if (link.version !== c.linkVersion) throw conflict()
      if (link.status === 'Revoked' && c.status === 'Verified')
        throw new Problem(409, 'Restore the revoked link to Pending before verifying it.')
      // A changed relationship needs fresh verification; an explicit revocation still takes effect.
      const status =
        link.relationship !== c.relationship && c.status !== 'Revoked' ? 'Pending' : c.status
      const updated =
        await tx.execute(sql`UPDATE campus.student_guardians SET relationship=${c.relationship},status=${status},version=version+1
        WHERE student_id=${id} AND guardian_id=${c.guardianId} AND version=${c.linkVersion} RETURNING version`)
      if (!updated.rowCount) throw conflict()
      return { guardianId: c.guardianId, version: c.linkVersion + 1 }
    }
    case 'portal':
      return linkPortal(tx, id, c)
    case 'invite':
      return inviteParent(tx, id, c.guardianId)
  }
}

// Finds a guardian to link to another child, by their name, mobile number or a child they already have.
export async function findGuardians(tx: Tx, input: unknown): Promise<GuardianOption[]> {
  await requireAccess(tx, 'manageAcademics')
  const q = findQuery.parse(input).q.toLowerCase()
  const { rows } = await tx.execute(sql`SELECT * FROM (
      SELECT g.id,g.name,g.phone,coalesce((SELECT array_agg(s.name ORDER BY s.name)
        FROM campus.student_guardians l JOIN campus.students s ON (s.school_id,s.id)=(l.school_id,l.student_id)
        WHERE (l.school_id,l.guardian_id)=(g.school_id,g.id)),'{}') AS students
      FROM campus.guardians g WHERE g.merged_into IS NULL) x
    WHERE strpos(lower(concat_ws(' ',name,phone,array_to_string(students,' '))),${q})>0
    ORDER BY name,id LIMIT 20`)
  return rows as GuardianOption[]
}

// Parents who are in the school's records more than once: the same mobile number and the same name.
// A number that many families have stands for no number, such as 9999999999 in an old list.
export async function repeatedGuardians(tx: Tx): Promise<RepeatedGuardian[]> {
  await requireAccess(tx, 'manageAcademics')
  const { rows } =
    await tx.execute(sql`WITH g AS MATERIALIZED (SELECT * FROM campus.guardians WHERE phone<>'' AND merged_into IS NULL
      AND phone IN (SELECT phone FROM campus.guardians WHERE phone<>'' AND merged_into IS NULL GROUP BY phone HAVING count(*) BETWEEN 2 AND 12))
    SELECT g.phone,g.id,g.name,EXISTS(SELECT FROM campus.portal_logins p WHERE p.guardian_id=g.id) AS login,
      coalesce((SELECT array_agg(s.name ORDER BY s.name) FROM campus.student_guardians l
        JOIN campus.students s ON (s.school_id,s.id)=(l.school_id,l.student_id) WHERE l.guardian_id=g.id AND l.status<>'Revoked'),'{}') AS students,
      (SELECT array_agg(o.id) FROM g o WHERE o.phone=g.phone AND o.id<>g.id AND campus.like_name(o.name,g.name)) AS twins
    FROM g ORDER BY g.phone,login DESC,cardinality(coalesce((SELECT array_agg(l.student_id) FROM campus.student_guardians l
      WHERE l.guardian_id=g.id AND l.status<>'Revoked'),'{}')) DESC,length(g.name) DESC,g.id`)
  const out: RepeatedGuardian[] = []
  const placed = new Set<string>()
  for (const r of rows) {
    const id = String(r.id)
    const twins = ((r.twins ?? []) as string[]).filter((x) => !placed.has(x))
    if (placed.has(id) || !twins.length) continue
    const records = rows
      .filter((x) => x.id === r.id || twins.includes(String(x.id)))
      .map(({ id, name, login, students }) => ({ id, name, login, students }))
    for (const x of records) placed.add(String(x.id))
    out.push({ phone: String(r.phone), records } as RepeatedGuardian)
  }
  return out
}

export async function joinRepeated(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = joinGuardians.parse(input)
  await tx.execute(sql`SELECT pg_advisory_xact_lock(8,hashtext(campus.school_ctx()))`)
  await lockMatching(tx)
  // Asked here in words, before the database refuses.
  const { rows } =
    await tx.execute(sql`SELECT g.id FROM campus.guardians k JOIN campus.guardians g ON g.phone=k.phone
      AND campus.like_name(g.name,k.name)
    WHERE k.id=${c.keep} AND k.phone<>'' AND k.merged_into IS NULL AND g.merged_into IS NULL AND g.id<>k.id
      AND g.id=ANY(${sql.param(c.join)}::uuid[])`)
  if (rows.length !== new Set(c.join).size)
    throw new Problem(
      409,
      'These records are no longer the same parent, or were joined already. Refresh the list.',
    )
  for (const g of rows)
    await tx.execute(sql`SELECT campus.join_guardians(${c.keep}::uuid,${g.id}::uuid)`)
  return { joined: rows.length }
}

export async function changeStudentRecord(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key).toLowerCase()
  const c = studentRecordCommand.parse(input)
  const hash = createHash('sha256').update(JSON.stringify(c)).digest('hex')

  // Shared guardians can be edited through several student records in the same school.
  // Serialize these mutations, including the request identity check and its audit entry.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(8,hashtext(campus.school_ctx()))`)
  const [previous] = (
    await tx.execute(
      sql`SELECT student_id,payload_hash FROM campus.student_record_events WHERE request_id=${c.requestId}`,
    )
  ).rows
  if (previous) {
    if (previous.student_id !== id || previous.payload_hash !== hash)
      throw new Problem(409, 'This request ID is already in use.')
    return readRecord(tx, id)
  }

  const student = await tx.execute(sql`SELECT 1 FROM campus.students WHERE id=${id}`)
  if (!student.rowCount) throw missing()
  const changed = await applyRecordCommand(tx, id, c)
  await tx.execute(sql`INSERT INTO campus.student_record_events(school_id,student_id,guardian_id,actor,action,version,request_id,payload_hash)
    VALUES(campus.school_ctx(),${id},${changed.guardianId},campus.user_ctx(),${c.action},${changed.version},${c.requestId},${hash})`)
  return readRecord(tx, id)
}
