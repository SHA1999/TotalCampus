import { createHash, randomUUID } from 'node:crypto'
import {
  changePlacement,
  classTitle,
  changeSectionStudents,
  createSection,
  editSection,
  nextClass,
  nextRoll,
  progressEnrolment,
  promoteSection,
  removeSection,
  id as validId,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import { chosenBranch, listBranches } from './branches'
import { conflict } from './conflict'

// Only a school with several branches hears about them.
const nameTaken = async (tx: Tx) =>
  new Problem(
    409,
    `This class already has a section with that name for this academic year${(await listBranches(tx)).length > 1 ? ' and branch' : ''}.`,
  )

export async function addSection(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const section = createSection.parse(input)
  section.branchId = (await chosenBranch(tx, section.branchId))?.id
  if (!section.branchId && !(await listBranches(tx)).find((b) => b.main)?.mine)
    throw invalid('Choose the branch of this section.')
  const result =
    await tx.execute(sql`INSERT INTO campus.sections(school_id,id,year,grade,name,capacity,branch_id)
    VALUES(campus.school_ctx(),${section.id},${section.year},${section.grade},${section.name},${section.capacity},${section.branchId ?? null}::uuid)
    ON CONFLICT DO NOTHING RETURNING id`)
  if (!result.rowCount) {
    const [existing] = (
      await tx.execute(
        sql`SELECT year,grade,name,capacity,branch_id FROM campus.sections WHERE id=${section.id}`,
      )
    ).rows
    if (!existing) throw await nameTaken(tx)
    if (
      existing.year !== section.year ||
      existing.grade !== section.grade ||
      existing.name !== section.name ||
      existing.capacity !== section.capacity ||
      (section.branchId && existing.branch_id !== section.branchId)
    )
      throw new Problem(409, 'This section ID is already in use.')
    return { ok: true }
  }
  await tx.execute(sql`INSERT INTO campus.academic_events(school_id,section_id,actor,action)
    VALUES(campus.school_ctx(),${section.id},campus.user_ctx(),'Section created')`)
  return { ok: true }
}

async function sectionEvent(tx: Tx, id: string, action: string, detail: string) {
  await tx.execute(sql`INSERT INTO campus.academic_events(school_id,section_id,actor,action,detail)
    VALUES(campus.school_ctx(),${id},campus.user_ctx(),${action},${detail})`)
}

const people = (count: number) => (count === 1 ? '1 student' : `${count} students`)

export async function changeSection(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key).toLowerCase()
  const c = editSection.parse(input)
  await lockAcademics(tx)
  const old = await targetSection(tx, id)
  const same = old.name === c.name && old.capacity === c.capacity
  if (same && (old.version === c.version || old.version === c.version + 1)) return { ok: true }
  if (old.version !== c.version) throw conflict()
  const used = await tx.execute(sql`SELECT 1 FROM campus.sections
    WHERE year=${old.year} AND grade=${old.grade} AND branch_id=${old.branch_id} AND name=${c.name} AND id<>${id}`)
  if (used.rowCount) throw await nameTaken(tx)
  const taken = await seatsTaken(tx, id)
  if (c.capacity < taken)
    throw new Problem(
      409,
      `This section has ${people(taken)}, so it needs at least ${taken} seats.`,
    )
  await tx.execute(sql`UPDATE campus.sections SET name=${c.name},capacity=${c.capacity},version=version+1
    WHERE id=${id}`)
  await sectionEvent(
    tx,
    id,
    'Section changed',
    `${old.name}, ${old.capacity} seats to ${c.name}, ${c.capacity} seats`,
  )
  return { ok: true }
}

export async function deleteSection(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key).toLowerCase()
  const c = removeSection.parse(input)
  await lockAcademics(tx)
  const old = await targetSection(tx, id)
  if (old.version !== c.version) throw conflict()
  const taken = await seatsTaken(tx, id)
  if (taken)
    throw new Problem(
      409,
      `This section has ${people(taken)}, past years included. Only an empty section can be deleted.`,
    )
  try {
    await tx.execute(sql`DELETE FROM campus.sections WHERE id=${id}`)
  } catch (err) {
    if ((err as { cause?: { code?: string } }).cause?.code === '23503')
      throw new Problem(
        409,
        'This section has timetable lessons, attendance, marks or classwork, so it cannot be deleted. You can rename it instead.',
      )
    throw err
  }
  await sectionEvent(
    tx,
    id,
    'Section deleted',
    `${classTitle(Number(old.grade))} ${old.label}, ${old.year}, ${old.capacity} seats`,
  )
  return { ok: true }
}

// Serialize enrolment changes and new lesson completions within each school.
export async function lockAcademics(tx: Tx) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(7,hashtext(campus.school_ctx()))`)
}

async function annualRecord(tx: Tx, id: string) {
  const [current] = (
    await tx.execute(sql`SELECT e.student_id,e.grade,e.year,e.active,p.section_id,p.roll,p.version
      FROM campus.annual_enrolments e LEFT JOIN campus.placements p
      ON (e.school_id,e.id)=(p.school_id,p.enrolment_id) WHERE e.id=${id}`)
  ).rows
  if (!current) throw missing()
  if (!current.active) throw new Problem(409, 'This annual enrolment is closed.')
  return current
}

async function targetSection(tx: Tx, sectionId: string) {
  const [section] = (
    await tx.execute(
      sql`SELECT year,grade,name,campus.section_label(name,branch_id) AS label,branch_id,capacity,version FROM campus.sections WHERE id=${sectionId}`,
    )
  ).rows
  if (!section) throw missing()
  return section
}

async function seatsTaken(tx: Tx, sectionId: string) {
  const [{ taken }] = (
    await tx.execute(
      sql`SELECT count(*)::int AS taken FROM campus.placements WHERE section_id=${sectionId}`,
    )
  ).rows
  return Number(taken)
}

async function reserveSeat(tx: Tx, id: string, sectionId: string, roll: number, capacity: number) {
  const [seats] = (
    await tx.execute(sql`SELECT count(*)::int AS occupied,coalesce(bool_or(roll=${roll}),false) AS taken
      FROM campus.placements WHERE section_id=${sectionId} AND enrolment_id<>${id}`)
  ).rows
  if (seats.taken) throw new Problem(409, 'This roll number is already in use in the section.')
  if (Number(seats.occupied) >= capacity) throw new Problem(409, 'This section is full.')
}

async function savePlacement(
  tx: Tx,
  id: string,
  grade: number,
  sectionId: string,
  roll: number,
  version: number,
) {
  // A student who left a section and joins one again carries on from the last recorded version.
  const [{ last }] = (
    await tx.execute(
      sql`SELECT greatest(${version}::int,max(version)) AS last FROM campus.academic_events WHERE enrolment_id=${id}`,
    )
  ).rows
  const next = Number(last) + 1
  const saved =
    await tx.execute(sql`INSERT INTO campus.placements AS p(school_id,enrolment_id,section_id,grade,roll,version)
    VALUES(campus.school_ctx(),${id},${sectionId},${grade},${roll},${next})
    ON CONFLICT(school_id,enrolment_id) DO UPDATE SET section_id=excluded.section_id,roll=excluded.roll,version=excluded.version
      WHERE p.version=${version} RETURNING version`)
  if (!saved.rowCount) throw conflict()
  await tx.execute(sql`INSERT INTO campus.academic_events(school_id,section_id,enrolment_id,actor,action,roll,version)
    VALUES(campus.school_ctx(),${sectionId},${id},campus.user_ctx(),${version ? 'Placement changed' : 'Placement assigned'},${roll},${next})`)
}

export async function placeStudent(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key)
  const placement = changePlacement.parse(input)
  const sectionId = placement.sectionId.toLowerCase()
  await lockAcademics(tx)
  const current = await annualRecord(tx, id)
  const version = Number(current.version ?? 0)
  const same = current.section_id === sectionId && current.roll === placement.roll
  if (same && [0, version, version - 1].includes(placement.version)) return { ok: true }
  if (version !== placement.version) throw conflict()

  const section = await targetSection(tx, sectionId)
  if (section.grade !== current.grade) throw invalid('Choose a section for the student’s class.')
  if (current.year !== null && section.year !== current.year)
    throw invalid('Choose a section in the current academic year or use annual progression.')
  await reserveSeat(tx, id, sectionId, placement.roll, Number(section.capacity))
  if (current.year === null) {
    const updated = await tx.execute(sql`UPDATE campus.annual_enrolments SET year=${section.year}
      WHERE id=${id} AND active AND year IS NULL RETURNING id`)
    if (!updated.rowCount) throw conflict()
  }
  await savePlacement(tx, id, Number(current.grade), sectionId, placement.roll, version)
  return { ok: true }
}

// Adds, moves or removes several students at once. Either every student changes or none does.
export async function changeStudentsInSection(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key).toLowerCase()
  const c = changeSectionStudents.parse(input)
  await lockAcademics(tx)
  const section = await targetSection(tx, id)
  const versions = new Map(
    c.action === 'add'
      ? c.students.map((student) => [student, 0])
      : c.students.map((student) => [student.id, student.version]),
  )
  const ids = [...versions.keys()]
  const students = (
    await tx.execute(sql`SELECT a.id,s.name,a.year,a.grade,a.active,p.section_id,p.roll,p.version
      FROM campus.annual_enrolments a JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
      LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
      WHERE a.id=ANY(${sql.param(ids)}::uuid[]) ORDER BY lower(s.name),a.id`)
  ).rows as {
    id: string
    name: string
    year: number | null
    grade: number
    active: boolean
    section_id: string | null
    roll: number | null
    version: number | null
  }[]
  if (students.length !== ids.length) throw missing()
  const closed = students.find((s) => !s.active)
  if (closed) throw new Problem(409, `${closed.name} has moved on from this academic year.`)
  // A retry finds the work already done.
  const target = c.action === 'move' ? c.sectionId : c.action === 'add' ? id : null
  const waiting = students.filter((s) => s.section_id !== target)
  if (!waiting.length) return { ok: true }

  if (c.action === 'remove') {
    for (const s of waiting) {
      if (s.section_id !== id || s.version !== versions.get(s.id)) throw conflict()
      const gone = await tx.execute(
        sql`DELETE FROM campus.placements WHERE enrolment_id=${s.id} AND version=${s.version} RETURNING roll`,
      )
      if (!gone.rowCount) throw conflict()
      await tx.execute(sql`INSERT INTO campus.academic_events(school_id,section_id,enrolment_id,actor,action,roll,version)
        VALUES(campus.school_ctx(),${id},${s.id},campus.user_ctx(),'Placement removed',${s.roll},${Number(s.version) + 1})`)
    }
    return { ok: true }
  }

  const to = c.action === 'move' ? await targetSection(tx, c.sectionId) : section
  if (to.grade !== section.grade || to.year !== section.year)
    throw invalid('Choose a section of the same class and academic year.')
  for (const s of waiting) {
    if (c.action === 'add') {
      if (s.section_id) throw new Problem(409, `${s.name} is already in another section.`)
      if (s.grade !== to.grade)
        throw invalid(
          `${s.name} is in ${classTitle(s.grade)}, not ${classTitle(Number(to.grade))}.`,
        )
      if (s.year !== null && s.year !== to.year)
        throw invalid(`${s.name} is enrolled in a different academic year.`)
    } else if (s.section_id !== id || s.version !== versions.get(s.id)) throw conflict()
  }
  const rolls = new Set(
    (await tx.execute(sql`SELECT roll FROM campus.placements WHERE section_id=${target}`)).rows.map(
      (row) => Number(row.roll),
    ),
  )
  const free = Math.max(0, Number(to.capacity) - rolls.size)
  if (waiting.length > free)
    throw new Problem(
      409,
      free
        ? `Section ${to.label} has ${free} free ${free === 1 ? 'seat' : 'seats'}, and you chose ${people(waiting.length)}.`
        : `Section ${to.label} is full.`,
    )
  // Students who can keep their number do so first, so that nobody else is given it.
  const keeps = (s: (typeof waiting)[number]) => c.action === 'move' && !rolls.has(Number(s.roll))
  const given = new Map(waiting.filter(keeps).map((s) => [s.id, Number(s.roll)]))
  for (const roll of given.values()) rolls.add(roll)
  for (const s of waiting) {
    const roll = given.get(s.id) ?? nextRoll(rolls)
    if (!roll) throw new Problem(409, `Section ${to.label} has no free roll number.`)
    rolls.add(roll)
    if (s.year === null)
      await tx.execute(
        sql`UPDATE campus.annual_enrolments SET year=${to.year} WHERE id=${s.id} AND active AND year IS NULL`,
      )
    await savePlacement(tx, s.id, Number(to.grade), String(target), roll, Number(s.version ?? 0))
  }
  return { ok: true }
}

type Progress = {
  requestId: string
  kind: 'Promotion' | 'Repeat'
  sectionId: string
  roll: number
}

// Checks that a section is where a student of this class and year goes next, and returns its class.
function nextYearClass(
  kind: Progress['kind'],
  from: { year: number; grade: number },
  section: Record<string, unknown>,
) {
  if (Number(section.year) <= from.year) throw invalid('Choose a section in a later academic year.')
  const grade = kind === 'Promotion' ? nextClass(from.grade) : from.grade
  if (!grade || section.grade !== grade)
    throw invalid(
      kind === 'Promotion'
        ? 'Choose a section in the next class.'
        : 'Choose a section in the same class.',
    )
  return grade
}

// Closes this year's enrolment and opens the next one in its section.
async function startNextYear(
  tx: Tx,
  id: string,
  student: string,
  year: number,
  grade: number,
  c: Progress,
  hash: string,
) {
  const closed = await tx.execute(
    sql`UPDATE campus.annual_enrolments SET active=false WHERE id=${id} AND active RETURNING id`,
  )
  if (!closed.rowCount) throw conflict()
  const next = randomUUID()
  await tx.execute(sql`INSERT INTO campus.annual_enrolments(school_id,id,student_id,year,grade,active,kind,request_id,previous_id,actor,payload_hash)
    VALUES(campus.school_ctx(),${next},${student},${year},${grade},true,${c.kind},${c.requestId},${id},campus.user_ctx(),${hash})`)
  await savePlacement(tx, next, grade, c.sectionId, c.roll, 0)
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex')

export async function progressStudent(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key).toLowerCase()
  const c = progressEnrolment.parse(input)
  const hash = digest(JSON.stringify(c))
  await lockAcademics(tx)
  const [previous] = (
    await tx.execute(
      sql`SELECT previous_id,payload_hash FROM campus.annual_enrolments WHERE request_id=${c.requestId}`,
    )
  ).rows
  if (previous) {
    if (previous.previous_id !== id || previous.payload_hash !== hash)
      throw new Problem(409, 'This request ID is already in use.')
    return { ok: true }
  }

  const current = await annualRecord(tx, id)
  if (current.year === null || current.version === null)
    throw new Problem(409, 'Assign the student to a section before annual progression.')
  if (current.version !== c.version) throw conflict()

  const section = await targetSection(tx, c.sectionId)
  const grade = nextYearClass(
    c.kind,
    { year: Number(current.year), grade: Number(current.grade) },
    section,
  )
  await reserveSeat(tx, id, c.sectionId, c.roll, Number(section.capacity))
  await startNextYear(tx, id, String(current.student_id), Number(section.year), grade, c, hash)
  return { ok: true }
}

// Moves the chosen students of a section into the next academic year. Either all of them move or none do.
export async function promoteStudents(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key).toLowerCase()
  const c = promoteSection.parse(input)
  await lockAcademics(tx)
  const section = await targetSection(tx, id)
  const target = await targetSection(tx, c.sectionId)
  const grade = nextYearClass(
    c.kind,
    { year: Number(section.year), grade: Number(section.grade) },
    target,
  )
  // Every student has an ID of their own that a retry works out again.
  const requests = new Map(
    c.students.map((s) => {
      const h = digest(`${c.requestId}:${s.id}`)
      return [
        s.id,
        `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`,
      ]
    }),
  )
  const hash = digest(JSON.stringify({ ...c, from: id }))
  const earlier = (
    await tx.execute(sql`SELECT payload_hash FROM campus.annual_enrolments
      WHERE request_id=ANY(${sql.param([...requests.values()])}::uuid[])`)
  ).rows
  if (earlier.length) {
    if (earlier.length !== c.students.length || earlier.some((e) => e.payload_hash !== hash))
      throw new Problem(409, 'This request ID is already in use.')
    return { ok: true }
  }

  const versions = new Map(c.students.map((s) => [s.id, s.version]))
  const students = (
    await tx.execute(sql`SELECT a.id,a.student_id,s.name,a.active,p.section_id,p.version
      FROM campus.annual_enrolments a JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
      LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
      WHERE a.id=ANY(${sql.param([...versions.keys()])}::uuid[]) ORDER BY p.roll,a.id`)
  ).rows as {
    id: string
    student_id: string
    name: string
    active: boolean
    section_id: string | null
    version: number | null
  }[]
  if (students.length !== versions.size) throw missing()
  const closed = students.find((s) => !s.active)
  if (closed) throw new Problem(409, `${closed.name} has moved on from this academic year.`)
  if (students.some((s) => s.section_id !== id || s.version !== versions.get(s.id)))
    throw conflict()

  const rolls = new Set(
    (
      await tx.execute(sql`SELECT roll FROM campus.placements WHERE section_id=${c.sectionId}`)
    ).rows.map((row) => Number(row.roll)),
  )
  const free = Math.max(0, Number(target.capacity) - rolls.size)
  if (students.length > free)
    throw new Problem(
      409,
      free
        ? `Section ${target.label} has ${free} free ${free === 1 ? 'seat' : 'seats'}, and you chose ${people(students.length)}.`
        : `Section ${target.label} is full.`,
    )
  // They keep the order of this year's roll numbers.
  for (const s of students) {
    const roll = nextRoll(rolls)
    if (!roll) throw new Problem(409, `Section ${target.label} has no free roll number.`)
    rolls.add(roll)
    await startNextYear(
      tx,
      s.id,
      s.student_id,
      Number(target.year),
      grade,
      { requestId: requests.get(s.id)!, kind: c.kind, sectionId: c.sectionId, roll },
      hash,
    )
  }
  return { ok: true }
}
