import {
  answersCommand,
  courseCommand,
  id as validId,
  type CourseCard,
  type LearnerCourseCard,
  type LearnerOpenCourse,
  type OpenCourse,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { ownRecord } from './learner'
import { courseUnits } from './teaching'

// Self-paced courses. Students in a range of classes take them outside the timetable.
async function courseCards(tx: Tx, where = sql`true`) {
  const { rows } =
    await tx.execute(sql`SELECT c.id,c.title,c.summary,c.first_grade AS "firstGrade",c.last_grade AS "lastGrade",
      c.published,c.version,campus.authors_catalog(c.id) AS author,
      (SELECT count(*)::int FROM campus.learning_units u JOIN campus.learning_lessons l ON (l.school_id,l.unit_id)=(u.school_id,u.id)
        WHERE u.course_id=c.id AND l.published) AS lessons,j.joined,j.completed
    FROM campus.learning_courses c CROSS JOIN LATERAL (SELECT count(*)::int AS joined,count(x.finished)::int AS completed
      FROM campus.learning_joins x WHERE x.course_id=c.id) j
    WHERE ${where} ORDER BY lower(c.title),c.id`)
  return rows as unknown as CourseCard[]
}
export async function courses(tx: Tx) {
  await requireAccess(tx, 'teach')
  return courseCards(tx)
}

export async function openCourse(tx: Tx, key: string): Promise<OpenCourse> {
  await requireAccess(tx, 'teach')
  const id = validId.parse(key).toLowerCase()
  const [card] = await courseCards(tx, sql`c.id=${id}`)
  if (!card) throw missing()
  const [extra] = (
    await tx.execute(sql`SELECT questions,pass FROM campus.learning_courses WHERE id=${id}`)
  ).rows
  // Row security shows students only to people who write this course.
  const { rows: roster } =
    await tx.execute(sql`SELECT s.id AS "studentId",s.name AS student,e.grade,e.section,j.best,
      j.code AS certificate,j.finished AS completed,
      (SELECT count(DISTINCT p.lesson_id)::int FROM campus.learning_progress p
        JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(p.school_id,p.enrolment_id)
        JOIN campus.learning_lessons l ON (l.school_id,l.id)=(p.school_id,p.lesson_id) AND l.published
        JOIN campus.learning_units u ON (u.school_id,u.id)=(l.school_id,l.unit_id)
        WHERE a.student_id=s.id AND u.course_id=j.course_id) AS finished
    FROM campus.learning_joins j JOIN campus.students s ON (s.school_id,s.id)=(j.school_id,j.student_id)
    LEFT JOIN LATERAL (SELECT a.grade,c.name AS section FROM campus.annual_enrolments a
      LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
      LEFT JOIN campus.sections c ON (c.school_id,c.id)=(p.school_id,p.section_id)
      WHERE (a.school_id,a.student_id)=(s.school_id,s.id) ORDER BY a.active DESC,a.year DESC NULLS LAST LIMIT 1) e ON true
    WHERE j.course_id=${id} ORDER BY lower(s.name),s.id`)
  return {
    ...card,
    ...extra,
    units: await courseUnits(tx, sql`u.course_id=${id}`),
    roster,
  } as unknown as OpenCourse
}

export async function saveCourse(tx: Tx, input: unknown) {
  await requireAccess(tx, 'teach')
  const c = courseCommand.parse(input)
  const questions = JSON.stringify(c.questions)
  const [old] = (
    await tx.execute(sql`SELECT title,summary,first_grade,last_grade,published,pass,version,campus.authors_catalog(id) AS author,
      questions=${questions}::jsonb AS "sameQuestions" FROM campus.learning_courses WHERE id=${c.id}`)
  ).rows
  if (old && !old.author) throw denied()
  const same =
    old?.sameQuestions &&
    old.title === c.title &&
    old.summary === c.summary &&
    old.first_grade === c.firstGrade &&
    old.last_grade === c.lastGrade &&
    old.published === c.published &&
    old.pass === c.pass
  if (same && [c.version, c.version + 1].includes(Number(old.version))) return { id: c.id }
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  if (c.published && !old?.published) {
    const ready =
      await tx.execute(sql`SELECT 1 FROM campus.learning_lessons l JOIN campus.learning_units u
      ON (u.school_id,u.id)=(l.school_id,l.unit_id) WHERE u.course_id=${c.id} AND l.published LIMIT 1`)
    if (!ready.rowCount) throw invalid('Add and publish a lesson before you publish the course.')
  }
  if (old) {
    const saved =
      await tx.execute(sql`UPDATE campus.learning_courses SET title=${c.title},summary=${c.summary},
      first_grade=${c.firstGrade},last_grade=${c.lastGrade},published=${c.published},questions=${questions}::jsonb,
      pass=${c.pass},version=version+1 WHERE id=${c.id} AND version=${c.version}`)
    if (!saved.rowCount) throw conflict()
    return { id: c.id }
  }
  const [role] = (
    await tx.execute(sql`SELECT campus.has_role(
      ARRAY['Admin','ERP Admin','Moderator','Course Creator','Education User']) AS ok`)
  ).rows
  if (!role.ok) throw denied()
  const added =
    await tx.execute(sql`INSERT INTO campus.learning_courses(school_id,id,title,summary,first_grade,last_grade,published,
      questions,pass,actor)
    VALUES(campus.school_ctx(),${c.id},${c.title},${c.summary},${c.firstGrade},${c.lastGrade},${c.published},
      ${questions}::jsonb,${c.pass},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (!added.rowCount) throw conflict()
  return { id: c.id }
}

export async function learnerCourses(tx: Tx, key: string) {
  await requireAccess(tx, 'family')
  const [row] = (
    await tx.execute(sql`SELECT campus.learner_catalog(${validId.parse(key)}::uuid) AS courses`)
  ).rows
  if (!row?.courses) throw missing()
  return row.courses as LearnerCourseCard[]
}
export async function learnerOpenCourse(tx: Tx, key: string, courseKey: string) {
  await requireAccess(tx, 'family')
  const [id, course] = [validId.parse(key), validId.parse(courseKey)]
  const [row] = (
    await tx.execute(sql`SELECT campus.learner_open_course(${id}::uuid,${course}::uuid) AS course`)
  ).rows
  if (!row?.course) throw missing()
  return row.course as LearnerOpenCourse
}
const refusals: Record<string, () => Problem> = {
  Missing: missing,
  Lessons: () => new Problem(409, 'Finish every lesson before the final test.'),
  Changed: () => new Problem(409, 'The test changed. Open the course again and retry.'),
}
export async function takeCourseTest(tx: Tx, key: string, courseKey: string, input: unknown) {
  const id = await ownRecord(tx, key)
  const course = validId.parse(courseKey)
  const { answers } = answersCommand.parse(input)
  const [row] = (
    await tx.execute(sql`SELECT campus.take_course_test(${id}::uuid,${course}::uuid,
      ${JSON.stringify(answers)}::jsonb) AS result`)
  ).rows
  const refusal = refusals[String(row.result)]
  if (refusal) throw refusal()
  return { percent: Number(row.result) }
}
