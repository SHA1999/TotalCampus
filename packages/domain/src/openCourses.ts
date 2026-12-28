import {
  answersCommand,
  courseCommand,
  courseLearnerQuery,
  id as validId,
  lessonPlaceCommand,
  stepAnswerCommand,
  type CourseCard,
  type CourseLearnerPage,
  type LearnerCourseCard,
  type LearnerOpenCourse,
  type OpenCourse,
  type StepResult,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, member, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { ownRecord } from './learner'
import { courseUnits, schoolClock } from './teaching'

// Courses outside the timetable. A mandatory one belongs to every student it is published to, and an
// optional one is there to choose.
// `cover` is the ID of a file here. The API turns it into an address that a picture can load.
async function courseCards(tx: Tx, where = sql`true`) {
  const { rows } =
    await tx.execute(sql`SELECT c.id,c.title,c.summary,c.first_grade AS "firstGrade",c.last_grade AS "lastGrade",
      c.published,c.version,campus.authors_catalog(c.id) AS author,c.required,c.due::text,c.category,c.cover_id AS cover,
      n.lessons,n.minutes,j.learners,j.joined,j.completed,j.overdue
    FROM campus.learning_courses c
    CROSS JOIN LATERAL (SELECT count(*)::int AS lessons,coalesce(sum(l.minutes),0)::int AS minutes FROM campus.learning_units u
      JOIN campus.learning_lessons l ON (l.school_id,l.unit_id)=(u.school_id,u.id)
      WHERE (u.school_id,u.course_id)=(c.school_id,c.id) AND l.published) n
    CROSS JOIN LATERAL (SELECT count(*)::int AS learners,count(*) FILTER(WHERE x.status<>'Not started')::int AS joined,
      count(*) FILTER(WHERE x.status='Completed')::int AS completed,
      count(*) FILTER(WHERE x.late AND x.status<>'Completed')::int AS overdue FROM campus.course_learners(c.id) x) j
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
    await tx.execute(sql`SELECT c.questions,c.pass,c.in_order AS "inOrder",c.outcomes,c.cover_id AS "coverId",
      CASE WHEN c.by_section THEN (SELECT coalesce(jsonb_agg(x.section_id ORDER BY x.section_id),'[]')
        FROM campus.learning_course_sections x WHERE x.course_id=c.id) END AS "sectionIds"
      FROM campus.learning_courses c WHERE c.id=${id}`)
  ).rows
  const { rows: sections } = await tx.execute(
    sql`SELECT id,year,grade,campus.section_label(name,branch_id) AS name FROM campus.sections
      WHERE year>=campus.learning_year() ORDER BY year,grade,name`,
  )
  const { rows: sizes } = await tx.execute(
    sql`SELECT year,grade,section AS "sectionId",students FROM campus.class_sizes()
      WHERE grade BETWEEN ${card.firstGrade} AND ${card.lastGrade} ORDER BY year,grade,section`,
  )
  return {
    ...card,
    ...extra,
    sections,
    sizes,
    units: await courseUnits(tx, sql`u.course_id=${id}`),
  } as unknown as OpenCourse
}

// Only the people who write the course receive rows.
export async function courseLearners(
  tx: Tx,
  key: string,
  query: unknown,
): Promise<CourseLearnerPage> {
  await requireAccess(tx, 'teach')
  const id = validId.parse(key).toLowerCase()
  const f = courseLearnerQuery.parse(query)
  const like = '%' + f.q.replace(/[\\%_]/g, '\\$&') + '%'
  const where = sql`${f.q ? sql`x.name ILIKE ${like}` : sql`true`} AND ${
    f.status === 'Overdue'
      ? sql`x.late AND x.status<>'Completed'`
      : f.status
        ? sql`x.status=${f.status}`
        : sql`true`
  }`
  const { rows } =
    await tx.execute(sql`WITH x AS MATERIALIZED (SELECT * FROM campus.course_learners(${id}::uuid) x WHERE ${where})
    SELECT (SELECT count(*)::int FROM x) AS total,(SELECT coalesce(jsonb_agg(jsonb_build_object('studentId',r.student,
      'student',r.name,'grade',r.grade,'section',r.section,'finished',r.finished,'status',r.status,'late',r.late,
      'opened',r.opened,'best',r.best,'certificate',r.code,'completed',r.completed) ORDER BY lower(r.name),r.student),'[]')
     FROM (SELECT * FROM x ORDER BY lower(x.name),x.student LIMIT ${f.size} OFFSET ${f.page * f.size}) r) AS rows`)
  return rows[0] as unknown as CourseLearnerPage
}

export async function saveCourse(tx: Tx, input: unknown) {
  const { login, permissions: p } = await member(tx)
  if (!p.teach) throw denied()
  const c = courseCommand.parse(input)
  const questions = JSON.stringify(c.questions)
  const outcomes = JSON.stringify(c.outcomes)
  const wanted = c.sectionIds && [...new Set(c.sectionIds)].sort()
  const [old] = (
    await tx.execute(sql`SELECT published,version,due::text,cover_id AS "coverId",campus.authors_catalog(id) AS author,
      (title,summary,first_grade,last_grade,published,pass,questions,required,due,by_section,in_order,category,outcomes,cover_id)
       IS NOT DISTINCT FROM (${c.title}::text,${c.summary}::text,${c.firstGrade}::int,${c.lastGrade}::int,${c.published}::boolean,
        ${c.pass}::int,${questions}::jsonb,${c.required}::boolean,${c.due}::date,${!!wanted}::boolean,${c.inOrder}::boolean,
        ${c.category}::text,${outcomes}::jsonb,${c.coverId}::uuid) AS same,
      ARRAY(SELECT x.section_id::text FROM campus.learning_course_sections x WHERE x.course_id=learning_courses.id) AS sections
      FROM campus.learning_courses WHERE id=${c.id}`)
  ).rows
  if (old && !old.author) throw denied()
  const kept = ((old?.sections ?? []) as string[]).sort()
  const same = old?.same && kept.join() === (wanted ?? []).join()
  if (same && [c.version, c.version + 1].includes(Number(old.version))) return { id: c.id }
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  if (c.due && c.due !== old?.due && c.due < (await schoolClock(tx)).today)
    throw invalid('Choose a last day that has not passed.')
  if (wanted) {
    const known =
      await tx.execute(sql`SELECT 1 FROM campus.sections WHERE id=ANY(${`{${wanted.join()}}`}::uuid[])
      AND grade BETWEEN ${c.firstGrade} AND ${c.lastGrade}`)
    if (known.rowCount !== wanted.length)
      throw invalid('Choose sections from the classes this course is for.')
  }
  if (c.coverId && c.coverId !== old?.coverId) {
    const [file] = (
      await tx.execute(
        sql`SELECT kind,owner FROM campus.learning_files WHERE id=${c.coverId} AND ready`,
      )
    ).rows
    if (file?.owner !== login) throw invalid('The cover did not finish uploading. Add it again.')
    if (!['image/jpeg', 'image/png'].includes(String(file.kind)))
      throw invalid('A cover is a JPEG or PNG picture.')
  }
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
      pass=${c.pass},required=${c.required},due=${c.due},by_section=${!!wanted},in_order=${c.inOrder},category=${c.category},
      outcomes=${outcomes}::jsonb,cover_id=${c.coverId},version=version+1 WHERE id=${c.id} AND version=${c.version}`)
    if (!saved.rowCount) throw conflict()
  } else {
    const [role] = (
      await tx.execute(sql`SELECT campus.has_role(
      ARRAY['Admin','ERP Admin','Moderator','Course Creator','Education User']) AS ok`)
    ).rows
    if (!role.ok) throw denied()
    const added =
      await tx.execute(sql`INSERT INTO campus.learning_courses(school_id,id,title,summary,first_grade,last_grade,published,
      questions,pass,required,due,by_section,in_order,category,outcomes,cover_id,actor)
    VALUES(campus.school_ctx(),${c.id},${c.title},${c.summary},${c.firstGrade},${c.lastGrade},${c.published},
      ${questions}::jsonb,${c.pass},${c.required},${c.due},${!!wanted},${c.inOrder},${c.category},${outcomes}::jsonb,
      ${c.coverId},campus.user_ctx()) ON CONFLICT DO NOTHING`)
    if (!added.rowCount) throw conflict()
  }
  if (kept.join() !== (wanted ?? []).join()) {
    await tx.execute(sql`DELETE FROM campus.learning_course_sections WHERE course_id=${c.id}`)
    for (const section of wanted ?? [])
      await tx.execute(sql`INSERT INTO campus.learning_course_sections(school_id,course_id,section_id)
        VALUES(campus.school_ctx(),${c.id},${section})`)
  }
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
export async function keepLessonPlace(tx: Tx, key: string, lessonKey: string, input: unknown) {
  const id = await ownRecord(tx, key)
  const c = lessonPlaceCommand.parse(input)
  const [row] = (
    await tx.execute(sql`SELECT campus.keep_lesson_place(${id}::uuid,${validId.parse(lessonKey)}::uuid,
      ${c.place}::text,${c.percent}::int) AS ok`)
  ).rows
  if (!row.ok) throw missing()
  return { ok: true }
}
export async function answerStep(tx: Tx, key: string, lessonKey: string, input: unknown) {
  const id = await ownRecord(tx, key)
  const c = stepAnswerCommand.parse(input)
  const [row] = (
    await tx.execute(sql`SELECT campus.answer_step(${id}::uuid,${validId.parse(lessonKey)}::uuid,
      ${c.stepId}::text,${c.choice}::int) AS result`)
  ).rows
  if (!row.result) throw missing()
  return row.result as StepResult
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
