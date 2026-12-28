import { createHash } from 'node:crypto'
import {
  id as validId,
  reminderDays,
  staffBackgroundCommand,
  staffDocumentCommand,
  staffFileLimit,
  staffFileQuery,
  staffMoveCommand,
  type StaffBackgroundCommand,
  type StaffCard,
  type StaffDocument,
  type StaffMove,
  type StaffRecords,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, member, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { schoolToday } from './ledger'
import { formatOf } from './media'
import { readObject, saveObject } from './objects'
import { employeeNow, lockStaff, saveEmployee } from './staff'

type Worker = { id: string; joined: string; left: string | null; category: string | null }

const documentFields = sql`d.id,d.kind,d.title,d.starts::text,d.ends::text,d.shared,d.renews,d.version,
  EXISTS(SELECT FROM campus.employee_documents n WHERE (n.school_id,n.renews)=(d.school_id,d.id)) AS renewed,
  CASE WHEN d.file_name IS NOT NULL THEN jsonb_build_object('name',d.file_name,'kind',d.file_kind,'bytes',d.bytes) END AS file`
// Documents of people who still work here that have ended or end within these days, and were not renewed.
export const endingDocuments = (today: string, days = reminderDays) =>
  sql`campus.employee_documents d JOIN campus.employees e ON (e.school_id,e.id)=(d.school_id,d.employee_id)
    WHERE d.ends<=${today}::date+${days}::int AND (e.left_on IS NULL OR e.left_on>=${today})
      AND NOT EXISTS(SELECT FROM campus.employee_documents n WHERE (n.school_id,n.renews)=(d.school_id,d.id))`

// Days that belong to two jobs at once count once.
export function teachingMonths(
  person: Worker,
  jobs: StaffBackgroundCommand['jobs'],
  today: string,
) {
  const day = (text: string) => Date.parse(text) / 86_400_000
  const here = person.left && person.left < today ? person.left : today
  const spans = jobs.filter((job) => job.teaching).map((job) => [day(job.from), day(job.to)])
  if (person.category === 'Teaching') spans.push([day(person.joined), day(here)])
  if (!spans.length) return null
  let total = 0
  let counted = -Infinity
  for (const [from, to] of spans.sort(([a], [b]) => a - b)) {
    total += Math.max(0, to - Math.max(from, counted + 1) + 1)
    counted = Math.max(counted, to)
  }
  return Math.floor(total / (365.25 / 12) + 0.01)
}

async function readBackground(tx: Tx, person: string) {
  const [row] = (
    await tx.execute(sql`SELECT qualifications,jobs,subjects,version FROM campus.employee_background
      WHERE employee_id=${person}`)
  ).rows
  return (row ?? null) as StaffBackgroundCommand | null
}
export async function staffRecords(
  tx: Tx,
  person: Worker,
  today: string,
  // HR managers see every document, and people the ones that are shared with them.
  sees: 'all' | 'shared' | 'none',
): Promise<StaffRecords> {
  const background = await readBackground(tx, person.id)
  const documents =
    sees === 'none'
      ? null
      : (
          await tx.execute(sql`SELECT ${documentFields} FROM campus.employee_documents d
          WHERE d.employee_id=${person.id} AND (d.shared OR ${sees === 'all'}) ORDER BY renewed,d.created DESC,d.id`)
        ).rows
  const { rows: moves } =
    await tx.execute(sql`SELECT m.id,m.kind,m.effective::text,m.from_role AS "fromRole",m.to_role AS "toRole",
      m.from_department AS "fromDepartment",m.to_department AS "toDepartment",a.name AS "fromBranch",b.name AS "toBranch",m.note
    FROM campus.employee_moves m LEFT JOIN campus.branches a ON (a.school_id,a.id)=(m.school_id,m.from_branch)
    LEFT JOIN campus.branches b ON (b.school_id,b.id)=(m.school_id,m.to_branch)
    WHERE m.employee_id=${person.id} ORDER BY m.effective DESC,m.created DESC,m.id`)
  return {
    background,
    teachingMonths: teachingMonths(person, background?.jobs ?? [], today),
    documents: documents as StaffDocument[] | null,
    moves: moves as unknown as StaffMove[],
  }
}

// Every change starts here: an HR manager, a person they can see, and one change at a time.
async function change(tx: Tx, key: string) {
  await requireAccess(tx, 'hrManage')
  const person = validId.parse(key).toLowerCase()
  await lockStaff(tx)
  const found = await employeeNow(tx, person)
  if (!found) throw missing()
  return found
}

export async function saveStaffBackground(tx: Tx, key: string, input: unknown) {
  const { version, ...c } = staffBackgroundCommand.parse(input)
  const { id } = await change(tx, key)
  const today = await schoolToday(tx)
  for (const job of c.jobs) {
    if (job.to < job.from) throw invalid(`The job at ${job.employer} ends before it starts.`)
    if (job.from < '1950-01-01' || job.to > today)
      throw invalid(`Check the dates of the job at ${job.employer}.`)
  }
  const late = c.qualifications.find((q) => q.year && q.year > Number(today.slice(0, 4)))
  if (late) throw invalid(`The year of ${late.name} is in the future.`)
  // The same subject typed twice counts once.
  c.subjects = c.subjects.filter(
    (x, i, all) => all.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i,
  )
  const old = await readBackground(tx, id)
  const shape = (x: Omit<StaffBackgroundCommand, 'version'>) =>
    JSON.stringify([
      x.qualifications.map((q) => [q.level, q.name, q.institution, q.year, q.result]),
      x.jobs.map((j) => [j.employer, j.role, j.from, j.to, j.teaching]),
      x.subjects,
    ])
  if (old && shape(old) === shape(c) && [version, version + 1].includes(old.version)) return { id }
  if ((old?.version ?? 0) !== version) throw conflict()
  await tx.execute(sql`INSERT INTO campus.employee_background AS b(school_id,employee_id,qualifications,jobs,subjects)
    VALUES(campus.school_ctx(),${id},${JSON.stringify(c.qualifications)}::jsonb,${JSON.stringify(c.jobs)}::jsonb,
      ${JSON.stringify(c.subjects)}::jsonb)
    ON CONFLICT(school_id,employee_id) DO UPDATE SET qualifications=excluded.qualifications,jobs=excluded.jobs,
      subjects=excluded.subjects,version=b.version+1`)
  return { id }
}

async function oneDocument(tx: Tx, person: string, document: string) {
  const [row] = (
    await tx.execute(sql`SELECT ${documentFields},d.object_key,d.sha256 FROM campus.employee_documents d
      WHERE d.employee_id=${person} AND d.id=${document}`)
  ).rows
  return row as (StaffDocument & { object_key: string | null; sha256: string | null }) | undefined
}

export async function saveStaffDocument(tx: Tx, key: string, input: unknown) {
  const { version, ...c } = staffDocumentCommand.parse(input)
  const person = await change(tx, key)
  if (c.starts && c.ends && c.ends < c.starts)
    throw invalid('The last day cannot be before the first day.')
  const old = await oneDocument(tx, person.id, c.id)
  const same = old && (Object.keys(c) as (keyof typeof c)[]).every((name) => c[name] === old[name])
  if (same && [version, version + 1].includes(old.version))
    return { id: c.id, version: old.version }
  if ((old?.version ?? 0) !== version) throw conflict()
  if (c.renews && c.renews !== old?.renews) {
    const before = await oneDocument(tx, person.id, c.renews)
    if (!before || before.id === c.id) throw invalid('Choose a document of this person to renew.')
    if (before.renewed) throw new Problem(409, 'This document has already been renewed.')
  }
  if (old)
    await tx.execute(sql`UPDATE campus.employee_documents SET kind=${c.kind},title=${c.title},starts=${c.starts},
      ends=${c.ends},shared=${c.shared},renews=${c.renews},version=version+1 WHERE id=${c.id}`)
  else {
    const [{ n }] = (
      await tx.execute(
        sql`SELECT count(*)::int AS n FROM campus.employee_documents WHERE employee_id=${person.id}`,
      )
    ).rows
    if (Number(n) >= 100) throw invalid('A person can have up to 100 documents. Remove old ones.')
    const added =
      await tx.execute(sql`INSERT INTO campus.employee_documents(school_id,id,employee_id,kind,title,starts,ends,shared,renews)
      VALUES(campus.school_ctx(),${c.id},${person.id},${c.kind},${c.title},${c.starts},${c.ends},${c.shared},${c.renews})
      ON CONFLICT(school_id,id) DO NOTHING`)
    if (!added.rowCount) throw new Problem(409, 'This request ID is already in use.')
  }
  return { id: c.id, version: version + 1 }
}

const label = (school: string, document: string) => `${school}:staff-document:${document}`
const endings: Record<string, string[]> = {
  'application/pdf': ['pdf'],
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
}
// Adds the file of a saved document, or puts a new one in its place.
export async function saveStaffFile(
  tx: Tx,
  key: string,
  documentKey: string,
  query: unknown,
  bytes: unknown,
) {
  const { name } = staffFileQuery.parse(query)
  const id = validId.parse(documentKey).toLowerCase()
  const person = await change(tx, key)
  const old = await oneDocument(tx, person.id, id)
  if (!old) throw missing()
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw invalid('Choose a file to upload.')
  if (bytes.length > staffFileLimit) throw invalid('This file is larger than 5 MB.')
  const kind = formatOf(bytes)
  if (!endings[kind]?.includes(name.split('.').at(-1)!.toLowerCase()))
    throw invalid('Upload a PDF, JPG or PNG file. The file’s contents must match its name.')
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (old.sha256 === digest && old.file?.name === name) return { id }
  const [{ school }] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows
  const object = await saveObject(
    tx,
    { school: String(school), area: 'staff', record: id, label: label(String(school), id) },
    bytes,
  )
  await tx.execute(sql`UPDATE campus.employee_documents SET file_name=${name},file_kind=${kind},bytes=${bytes.length},
    sha256=${digest},object_key=${object} WHERE id=${id}`)
  return { id }
}
// Row security lets HR managers and the person themselves through. A look by HR is in the audit log.
export async function staffFile(tx: Tx, key: string, documentKey: string) {
  const { permissions: p } = await member(tx)
  if (!p.hrManage && !p.hrSelf) throw denied()
  const person = validId.parse(key).toLowerCase()
  const id = validId.parse(documentKey).toLowerCase()
  const old = await oneDocument(tx, person, id)
  if (!old?.file) throw missing()
  await tx.execute(sql`SELECT campus.log_staff_document_seen(${id})`)
  const [{ school }] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows
  return { ...old.file, content: await readObject(old, label(String(school), id)) }
}
export async function removeStaffDocument(tx: Tx, key: string, documentKey: string) {
  const id = validId.parse(documentKey).toLowerCase()
  const person = await change(tx, key)
  // The one that took over from it stays, and stands on its own.
  await tx.execute(
    sql`UPDATE campus.employee_documents SET renews=NULL WHERE employee_id=${person.id} AND renews=${id}`,
  )
  await tx.execute(
    sql`DELETE FROM campus.employee_documents WHERE employee_id=${person.id} AND id=${id}`,
  )
  return { id }
}

// Changes the staff record and keeps what it was before, so the history and the record always agree.
export async function saveStaffMove(tx: Tx, key: string, input: unknown) {
  const c = staffMoveCommand.parse(input)
  const old = await change(tx, key)
  const [done] = (
    await tx.execute(
      sql`SELECT employee_id,kind,effective::text,note FROM campus.employee_moves WHERE id=${c.id}`,
    )
  ).rows
  if (done) {
    if (done.employee_id === old.id && done.kind === c.kind && done.effective === c.effective)
      return { id: c.id }
    throw new Problem(409, 'This request ID is already in use.')
  }
  const today = await schoolToday(tx)
  if (c.effective > today) throw invalid('Record a future change on the day it starts.')
  if (c.effective < old.joined) throw invalid('This date is before the joining date.')
  const [last] = (
    await tx.execute(
      sql`SELECT max(effective)::text AS day FROM campus.employee_moves WHERE employee_id=${old.id}`,
    )
  ).rows
  if (last.day && c.effective < String(last.day))
    throw invalid('There is a later change in the history. Choose a date on or after it.')
  await saveEmployee(tx, {
    ...old,
    designation: c.designation,
    department: c.department,
    branchId: c.branchId === undefined ? old.branchId : c.branchId,
    managerId: c.managerId,
    version: c.version,
  })
  const now = (await employeeNow(tx, old.id))!
  if (
    now.designation === old.designation &&
    now.department === old.department &&
    now.branchId === old.branchId
  )
    throw invalid('Change the role, department or branch.')
  await tx.execute(sql`INSERT INTO campus.employee_moves(school_id,id,employee_id,kind,effective,from_role,to_role,
      from_department,to_department,from_branch,to_branch,note)
    VALUES(campus.school_ctx(),${c.id},${old.id},${c.kind},${c.effective},${old.designation},${now.designation},
      ${old.department},${now.department},${old.branchId},${now.branchId},${c.note})`)
  return { id: c.id }
}
// Takes a wrong entry out of the history. The staff record itself stays as it is.
export async function removeStaffMove(tx: Tx, key: string, moveKey: string) {
  const id = validId.parse(moveKey).toLowerCase()
  const person = await change(tx, key)
  await tx.execute(
    sql`DELETE FROM campus.employee_moves WHERE employee_id=${person.id} AND id=${id}`,
  )
  return { id }
}

// What is printed on the ID cards of everyone who works here.
export async function staffCards(tx: Tx): Promise<StaffCard[]> {
  await requireAccess(tx, 'hrManage')
  const { rows } =
    await tx.execute(sql`SELECT e.id,e.name,e.code,e.designation,e.department,b.name AS branch,
      coalesce(d.blood_group,'') AS "bloodGroup",coalesce(d.contacts->0->>'phone','') AS emergency
    FROM campus.employees e LEFT JOIN campus.employee_details d ON (d.school_id,d.employee_id)=(e.school_id,e.id)
    LEFT JOIN campus.branches b ON (b.school_id,b.id)=(e.school_id,e.branch_id)
    WHERE e.left_on IS NULL OR e.left_on>=${await schoolToday(tx)} ORDER BY e.name,e.id`)
  return rows as unknown as StaffCard[]
}
