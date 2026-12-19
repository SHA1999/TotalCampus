import { createHash, randomUUID } from 'node:crypto'
import { changePlacement, createSection, progressEnrolment, id as validId } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'

export async function addSection(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const section = createSection.parse(input)
  const result =
    await tx.execute(sql`INSERT INTO campus.sections(school_id,id,year,grade,name,capacity)
    VALUES(campus.school_ctx(),${section.id},${section.year},${section.grade},${section.name},${section.capacity})
    ON CONFLICT DO NOTHING RETURNING id`)
  if (!result.rowCount) {
    const [existing] = (
      await tx.execute(
        sql`SELECT year,grade,name,capacity FROM campus.sections WHERE id=${section.id}`,
      )
    ).rows
    if (!existing)
      throw new Problem(
        409,
        'This class already has a section with that name for this academic year.',
      )
    if (
      existing.year !== section.year ||
      existing.grade !== section.grade ||
      existing.name !== section.name ||
      existing.capacity !== section.capacity
    )
      throw new Problem(409, 'This section ID is already in use.')
    return { ok: true }
  }
  await tx.execute(sql`INSERT INTO campus.academic_events(school_id,section_id,actor,action)
    VALUES(campus.school_ctx(),${section.id},campus.user_ctx(),'Section created')`)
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
    await tx.execute(sql`SELECT year,grade,capacity FROM campus.sections WHERE id=${sectionId}`)
  ).rows
  if (!section) throw missing()
  return section
}

async function reserveSeat(tx: Tx, id: string, sectionId: string, roll: number, capacity: number) {
  const [seats] = (
    await tx.execute(sql`SELECT count(*)::int AS occupied,coalesce(bool_or(roll=${roll}),false) AS taken
      FROM campus.placements WHERE section_id=${sectionId} AND enrolment_id<>${id}`)
  ).rows
  if (seats.taken) throw new Problem(409, 'This roll number is already in use in the section.')
  if (Number(seats.occupied) >= capacity)
    throw new Problem(409, 'This section is full.')
}

async function savePlacement(tx: Tx, id: string, grade: number, sectionId: string, roll: number, version: number) {
  const saved =
    await tx.execute(sql`INSERT INTO campus.placements AS p(school_id,enrolment_id,section_id,grade,roll,version)
    VALUES(campus.school_ctx(),${id},${sectionId},${grade},${roll},${version + 1})
    ON CONFLICT(school_id,enrolment_id) DO UPDATE SET section_id=excluded.section_id,roll=excluded.roll,version=excluded.version
      WHERE p.version=${version} RETURNING version`)
  if (!saved.rowCount) throw conflict()
  await tx.execute(sql`INSERT INTO campus.academic_events(school_id,section_id,enrolment_id,actor,action,roll,version)
    VALUES(campus.school_ctx(),${sectionId},${id},campus.user_ctx(),${version ? 'Placement changed' : 'Placement assigned'},${roll},${version + 1})`)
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
  if (same && (version === placement.version || version === placement.version + 1))
    return { ok: true }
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

export async function progressStudent(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key).toLowerCase()
  const c = progressEnrolment.parse(input)
  const hash = createHash('sha256').update(JSON.stringify(c)).digest('hex')
  await lockAcademics(tx)
  const [previous] = (
    await tx.execute(sql`SELECT previous_id,payload_hash FROM campus.annual_enrolments WHERE request_id=${c.requestId}`)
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
  if (Number(section.year) <= Number(current.year))
    throw invalid('Choose a section in a later academic year.')
  const grade = Number(current.grade) + (c.kind === 'Promotion' ? 1 : 0)
  if (section.grade !== grade)
    throw invalid(c.kind === 'Promotion' ? 'Choose a section in the next class.' : 'Choose a section in the same class.')
  await reserveSeat(tx, id, c.sectionId, c.roll, Number(section.capacity))

  const closed = await tx.execute(sql`UPDATE campus.annual_enrolments SET active=false WHERE id=${id} AND active RETURNING id`)
  if (!closed.rowCount) throw conflict()
  const next = randomUUID()
  await tx.execute(sql`INSERT INTO campus.annual_enrolments(school_id,id,student_id,year,grade,active,kind,request_id,previous_id,actor,payload_hash)
    VALUES(campus.school_ctx(),${next},${current.student_id},${section.year},${grade},true,${c.kind},${c.requestId},${id},campus.user_ctx(),${hash})`)
  await savePlacement(tx, next, grade, c.sectionId, c.roll, 0)
  return { ok: true }
}
