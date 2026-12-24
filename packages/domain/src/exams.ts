import {
  examCommand,
  examVersion,
  gradeScaleCommand,
  id as validId,
  markSheetCommand,
  paperCommand,
  type ExamList,
  type ExamResults,
  type GradeBand,
  type MarkSheet,
  type ReportCard,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { schoolToday } from './ledger'
import { academicYear } from './timetable'

// Placements stay still while marks are saved or results are issued.
const holdRoster = (tx: Tx) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock_shared(7,hashtext(campus.school_ctx()))`)
const lockExams = (tx: Tx, shared = false) =>
  shared
    ? tx.execute(sql`SELECT pg_advisory_xact_lock_shared(12,hashtext(campus.school_ctx()))`)
    : tx.execute(sql`SELECT pg_advisory_xact_lock(12,hashtext(campus.school_ctx()))`)

const bandsOf = async (tx: Tx) =>
  (
    await tx.execute(
      sql`SELECT minimum::int AS minimum,grade FROM campus.grade_bands ORDER BY minimum DESC`,
    )
  ).rows as GradeBand[]
const gradeFor = (percent: number, bands: GradeBand[]) =>
  bands.find((band) => percent >= band.minimum)?.grade ?? ''

export async function saveGradeScale(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = gradeScaleCommand.parse(input)
  const bands = [...c.bands].sort((a, b) => b.minimum - a.minimum)
  if (bands.at(-1)!.minimum !== 0) throw invalid('The lowest grade must start at 0%.')
  if (
    new Set(bands.map((b) => b.minimum)).size !== bands.length ||
    new Set(bands.map((b) => b.grade)).size !== bands.length
  )
    throw invalid('Use each grade and each starting percentage once.')
  await lockExams(tx)
  const [scale] = (await tx.execute(sql`SELECT version FROM campus.grade_scales`)).rows
  const shape = (list: GradeBand[]) => JSON.stringify(list.map((b) => [b.minimum, b.grade]))
  const same = shape(await bandsOf(tx)) === shape(bands)
  if (same && (scale.version === c.version || scale.version === c.version + 1)) return { ok: true }
  if (scale.version !== c.version) throw conflict()
  await tx.execute(sql`DELETE FROM campus.grade_bands`)
  await tx.execute(sql`INSERT INTO campus.grade_bands(school_id,minimum,grade)
    SELECT campus.school_ctx(),x.minimum,x.grade FROM jsonb_to_recordset(${JSON.stringify(bands)}::jsonb) x(minimum smallint,grade text)`)
  await tx.execute(sql`UPDATE campus.grade_scales SET version=version+1`)
  return { ok: true }
}

export async function examList(tx: Tx): Promise<ExamList> {
  await requireAccess(tx, 'roster')
  const today = await schoolToday(tx)
  const year = academicYear(today)
  const [scale] = (await tx.execute(sql`SELECT version FROM campus.grade_scales`)).rows
  const { rows: exams } = await tx.execute(sql`SELECT id,grade,name,published,issue,version
    FROM campus.exams WHERE year=${year} ORDER BY grade,created,id`)
  const { rows: papers } =
    await tx.execute(sql`SELECT p.exam_id,p.id,p.subject_id AS "subjectId",s.name AS subject,p.held::text,
      to_char(p.starts,'HH24:MI') AS starts,to_char(p.ends,'HH24:MI') AS ends,p.maximum::int,p.pass::int,p.version
    FROM campus.exam_papers p JOIN campus.exams e ON (e.school_id,e.id)=(p.school_id,p.exam_id)
    JOIN campus.subjects s ON (s.school_id,s.id)=(p.school_id,p.subject_id)
    WHERE e.year=${year} ORDER BY p.held,p.starts,s.name`)
  const { rows: sheets } =
    await tx.execute(sql`SELECT p.exam_id,p.id AS "paperId",c.id AS "sectionId",n.students,n.entered
    FROM campus.exam_papers p JOIN campus.exams e ON (e.school_id,e.id)=(p.school_id,p.exam_id)
    JOIN campus.sections c ON (c.school_id,c.year,c.grade)=(e.school_id,e.year,e.grade)
    CROSS JOIN LATERAL (SELECT count(*)::int AS students,count(*) FILTER(WHERE m.absent OR m.marks IS NOT NULL)::int AS entered
      FROM campus.placements q JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(q.school_id,q.enrolment_id)
      LEFT JOIN campus.exam_marks m ON (m.school_id,m.paper_id,m.enrolment_id)=(p.school_id,p.id,a.id)
      WHERE q.section_id=c.id AND a.active) n
    WHERE e.year=${year} AND campus.marks_paper(p.id,c.id) ORDER BY c.name`)
  const of = (rows: Record<string, unknown>[], exam: unknown) =>
    rows.filter((row) => row.exam_id === exam).map(({ exam_id: _, ...row }) => row)
  return {
    today,
    year,
    scale: { version: Number(scale.version), bands: await bandsOf(tx) },
    exams: exams.map((exam) => ({
      ...exam,
      papers: of(papers, exam.id),
      sheets: of(sheets, exam.id),
    })),
  } as unknown as ExamList
}

export async function createExam(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = examCommand.parse(input)
  const period = await tx.execute(
    sql`SELECT 1 FROM campus.sections WHERE year=${c.year} AND grade=${c.grade} LIMIT 1`,
  )
  if (!period.rowCount)
    throw new Problem(409, 'Create a section for this class and academic year first.')
  const added = await tx.execute(sql`INSERT INTO campus.exams(school_id,id,year,grade,name,actor)
    VALUES(campus.school_ctx(),${c.id},${c.year},${c.grade},${c.name},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (added.rowCount) return { id: c.id }
  const [old] = (await tx.execute(sql`SELECT year,grade,name FROM campus.exams WHERE id=${c.id}`))
    .rows
  if (!old) throw new Problem(409, 'This class already has an exam with that name this year.')
  if (old.year !== c.year || old.grade !== c.grade || old.name !== c.name)
    throw new Problem(409, 'This request ID is already in use.')
  return { id: c.id }
}

type ExamRow = {
  id: string
  year: number
  grade: number
  published: boolean
  issue: number
  version: number
}
async function readExam(tx: Tx, key: string) {
  const id = validId.parse(key).toLowerCase()
  const [exam] = (
    await tx.execute(
      sql`SELECT id,year,grade,published,issue,version FROM campus.exams WHERE id=${id}`,
    )
  ).rows
  if (!exam) throw missing()
  return exam as unknown as ExamRow
}
const publishedProblem = () =>
  new Problem(409, 'The results are published. Withdraw them before making changes.')

export async function removeExam(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const { version } = examVersion.parse(input)
  await lockExams(tx)
  const exam = await readExam(tx, key)
  if (exam.version !== version) throw conflict()
  const used = await tx.execute(sql`SELECT 1 FROM campus.mark_sheets m JOIN campus.exam_papers p
    ON (p.school_id,p.id)=(m.school_id,m.paper_id) WHERE p.exam_id=${exam.id} LIMIT 1`)
  if (used.rowCount || exam.issue)
    throw new Problem(409, 'This exam has marks or report cards and cannot be deleted.')
  await tx.execute(sql`DELETE FROM campus.exam_papers WHERE exam_id=${exam.id}`)
  await tx.execute(sql`DELETE FROM campus.exams WHERE id=${exam.id}`)
  return { ok: true }
}

async function paperHasMarks(tx: Tx, id: string) {
  return !!(await tx.execute(sql`SELECT 1 FROM campus.mark_sheets WHERE paper_id=${id} LIMIT 1`))
    .rowCount
}

export async function savePaper(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = paperCommand.parse(input)
  if (c.ends <= c.starts) throw invalid('The paper must end after it starts.')
  if (c.pass > c.maximum) throw invalid('The pass mark cannot be more than the maximum.')
  await lockExams(tx)
  const exam = await readExam(tx, key)
  const [old] = (
    await tx.execute(sql`SELECT exam_id,subject_id,held::text,to_char(starts,'HH24:MI') AS starts,
      to_char(ends,'HH24:MI') AS ends,maximum::int,pass::int,version FROM campus.exam_papers WHERE id=${c.id}`)
  ).rows
  if (old && old.exam_id !== exam.id) throw new Problem(409, 'This request ID is already in use.')
  const same =
    old &&
    JSON.stringify([old.subject_id, old.held, old.starts, old.ends, old.maximum, old.pass]) ===
      JSON.stringify([c.subjectId, c.held, c.starts, c.ends, c.maximum, c.pass])
  if (same && (old.version === c.version || old.version === c.version + 1)) return { id: c.id }
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  if (exam.published) throw publishedProblem()
  if (academicYear(c.held) !== exam.year)
    throw invalid('Choose a date in the exam’s academic year.')
  const subject = await tx.execute(
    sql`SELECT 1 FROM campus.subjects WHERE id=${c.subjectId} AND (active OR id=${(old?.subject_id as string) ?? null}::uuid)`,
  )
  if (!subject.rowCount) throw invalid('Choose an active subject.')
  const [clash] = (
    await tx.execute(sql`SELECT subject_id=${c.subjectId} AS subject FROM campus.exam_papers
      WHERE exam_id=${exam.id} AND id<>${c.id} AND (subject_id=${c.subjectId}
        OR (held=${c.held} AND starts<${c.ends}::time AND ends>${c.starts}::time)) ORDER BY 1 DESC LIMIT 1`)
  ).rows
  if (clash)
    throw new Problem(
      409,
      clash.subject
        ? 'This exam already has a paper for that subject.'
        : 'Another paper in this exam is held at that time.',
    )
  if (old) {
    // Marks already entered were given out of the saved maximum.
    const fixed = old.maximum !== c.maximum || old.pass !== c.pass || old.subject_id !== c.subjectId
    if (fixed && (await paperHasMarks(tx, c.id)))
      throw new Problem(409, 'Marks are already entered. Only the date and time can change.')
    await tx.execute(sql`UPDATE campus.exam_papers SET subject_id=${c.subjectId},held=${c.held},starts=${c.starts},ends=${c.ends},
      maximum=${c.maximum},pass=${c.pass},version=version+1 WHERE id=${c.id}`)
  } else
    await tx.execute(sql`INSERT INTO campus.exam_papers(school_id,id,exam_id,subject_id,held,starts,ends,maximum,pass)
      VALUES(campus.school_ctx(),${c.id},${exam.id},${c.subjectId},${c.held},${c.starts},${c.ends},${c.maximum},${c.pass})`)
  return { id: c.id }
}

export async function removePaper(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key).toLowerCase()
  const { version } = examVersion.parse(input)
  await lockExams(tx)
  const [paper] = (
    await tx.execute(sql`SELECT exam_id,version FROM campus.exam_papers WHERE id=${id}`)
  ).rows
  if (!paper) throw missing()
  if (paper.version !== version) throw conflict()
  if ((await readExam(tx, String(paper.exam_id))).published) throw publishedProblem()
  if (await paperHasMarks(tx, id))
    throw new Problem(409, 'This paper has marks and cannot be removed.')
  await tx.execute(sql`DELETE FROM campus.exam_papers WHERE id=${id}`)
  return { ok: true }
}

async function readSheet(tx: Tx, paperKey: string, sectionKey: string) {
  await requireAccess(tx, 'roster')
  const paperId = validId.parse(paperKey).toLowerCase()
  const sectionId = validId.parse(sectionKey).toLowerCase()
  const [paper] = (
    await tx.execute(sql`SELECT p.held::text,p.maximum::int,e.published,campus.marks_paper(p.id,c.id) AS mine,
        s.version,(SELECT name FROM campus.teachers() WHERE login=s.actor) AS actor
      FROM campus.exam_papers p JOIN campus.exams e ON (e.school_id,e.id)=(p.school_id,p.exam_id)
      JOIN campus.sections c ON (c.school_id,c.year,c.grade)=(e.school_id,e.year,e.grade)
      LEFT JOIN campus.mark_sheets s ON (s.school_id,s.paper_id,s.section_id)=(p.school_id,p.id,c.id)
      WHERE p.id=${paperId} AND c.id=${sectionId}`)
  ).rows
  if (!paper) throw missing()
  if (!paper.mine) throw denied()
  const { rows: students } =
    await tx.execute(sql`SELECT a.id AS "enrolmentId",s.name AS student,q.roll,m.marks::float8 AS marks,
        coalesce(m.absent,false) AS absent
      FROM campus.placements q JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(q.school_id,q.enrolment_id)
      JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
      LEFT JOIN campus.exam_marks m ON (m.school_id,m.enrolment_id)=(a.school_id,a.id) AND m.paper_id=${paperId}
      WHERE q.section_id=${sectionId} AND a.active ORDER BY q.roll,s.name`)
  const closed = paper.published
    ? 'The results are published. An administrator can withdraw them for corrections.'
    : String(paper.held) > (await schoolToday(tx))
      ? 'Marks can be entered from the day of the paper.'
      : null
  const sheet = {
    version: Number(paper.version ?? 0),
    closed,
    actor: paper.actor ?? null,
    students,
  }
  return {
    paperId,
    sectionId,
    maximum: Number(paper.maximum),
    sheet: sheet as unknown as MarkSheet,
  }
}

export async function markSheet(tx: Tx, paper: string, section: string) {
  return (await readSheet(tx, paper, section)).sheet
}

export async function saveMarkSheet(tx: Tx, paper: string, section: string, input: unknown) {
  const c = markSheetCommand.parse(input)
  await holdRoster(tx)
  await lockExams(tx, true)
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(13,hashtext(campus.school_ctx()||${(paper + section).toLowerCase()}::text))`,
  )
  const { paperId, sectionId, maximum, sheet } = await readSheet(tx, paper, section)
  if (sheet.closed) throw new Problem(409, sheet.closed)
  const marks = new Map(c.marks.map((row) => [row.enrolmentId, row]))
  if (marks.size !== c.marks.length) throw invalid('Enter each student once.')
  if (marks.size !== sheet.students.length || sheet.students.some((s) => !marks.has(s.enrolmentId)))
    throw new Problem(409, 'The class list has changed. Refresh and try again.')
  if (c.marks.some((row) => row.marks !== null && row.marks > maximum))
    throw invalid(`Marks cannot be more than ${maximum}.`)
  const same = sheet.students.every((s) => {
    const row = marks.get(s.enrolmentId)!
    return row.marks === s.marks && row.absent === s.absent
  })
  if (same && (sheet.version === c.version || sheet.version === c.version + 1))
    return { version: sheet.version }
  if (sheet.version !== c.version) throw conflict()
  const version = sheet.version + 1
  await tx.execute(sql`INSERT INTO campus.mark_sheets(school_id,paper_id,section_id,version,actor)
    VALUES(campus.school_ctx(),${paperId},${sectionId},${version},campus.user_ctx())
    ON CONFLICT(school_id,paper_id,section_id) DO UPDATE SET version=excluded.version,actor=excluded.actor,updated=now()`)
  const rows = JSON.stringify(
    c.marks.map((row) => ({ id: row.enrolmentId, marks: row.marks, absent: row.absent })),
  )
  await tx.execute(sql`INSERT INTO campus.exam_marks(school_id,paper_id,enrolment_id,marks,absent)
    SELECT campus.school_ctx(),${paperId}::uuid,x.id,x.marks,x.absent
    FROM jsonb_to_recordset(${rows}::jsonb) x(id uuid,marks numeric,absent boolean)
    ON CONFLICT(school_id,paper_id,enrolment_id) DO UPDATE SET marks=excluded.marks,absent=excluded.absent`)
  await tx.execute(sql`INSERT INTO campus.mark_revisions(school_id,paper_id,section_id,version,actor,marks)
    VALUES(campus.school_ctx(),${paperId},${sectionId},${version},campus.user_ctx(),${rows}::jsonb)`)
  return { version }
}

// Report cards worked out from the current marks, attendance and grade scale.
async function draftCards(tx: Tx, exam: ExamRow) {
  const bands = await bandsOf(tx)
  const { rows: papers } =
    await tx.execute(sql`SELECT p.id,s.name AS subject,p.maximum::int,p.pass::int FROM campus.exam_papers p
      JOIN campus.subjects s ON (s.school_id,s.id)=(p.school_id,p.subject_id) WHERE p.exam_id=${exam.id} ORDER BY p.held,p.starts,s.name`)
  const { rows: students } =
    await tx.execute(sql`SELECT a.id,q.section_id,s.name AS student,q.roll,campus.section_label(c.name,c.branch_id) AS section,
        campus.admission_label(x.admission_no,s.own_admission_no) AS admission_no,
        (SELECT jsonb_object_agg(m.paper_id,jsonb_build_object('marks',m.marks,'absent',m.absent)) FROM campus.exam_marks m
          JOIN campus.exam_papers p ON (p.school_id,p.id)=(m.school_id,m.paper_id) WHERE p.exam_id=${exam.id} AND m.enrolment_id=a.id) AS marks,
        (SELECT jsonb_build_object('days',count(*),'attended',count(*) FILTER(WHERE t.status IN ('Present','Late'))
          +0.5*count(*) FILTER(WHERE t.status='Half day')) FROM campus.attendance_marks t WHERE t.enrolment_id=a.id) AS attendance
      FROM campus.annual_enrolments a JOIN campus.placements q ON (q.school_id,q.enrolment_id)=(a.school_id,a.id)
      JOIN campus.sections c ON (c.school_id,c.id)=(q.school_id,q.section_id)
      JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
      JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
      WHERE a.active AND a.year=${exam.year} AND a.grade=${exam.grade} ORDER BY c.name,q.roll,s.name`)
  let missingMarks = 0
  const cards = students.map((row): ReportCard => {
    const marks = (row.marks ?? {}) as Record<string, { marks: number | null; absent: boolean }>
    const results = papers.map((paper) => {
      const mark = marks[String(paper.id)] ?? { marks: null, absent: false }
      const maximum = Number(paper.maximum)
      if (mark.marks === null && !mark.absent) missingMarks++
      return {
        subject: String(paper.subject),
        maximum,
        pass: Number(paper.pass),
        marks: mark.marks,
        absent: mark.absent,
        grade: mark.marks === null ? null : gradeFor((mark.marks / maximum) * 100, bands),
        passed: mark.marks !== null && mark.marks >= Number(paper.pass),
      }
    })
    // Whole hundredths keep the total exact.
    const total = results.reduce((sum, r) => sum + Math.round((r.marks ?? 0) * 100), 0) / 100
    const maximum = results.reduce((sum, r) => sum + r.maximum, 0)
    const percent = maximum ? (total / maximum) * 100 : 0
    const attendance = row.attendance as { days: number; attended: number }
    return {
      enrolmentId: String(row.id),
      sectionId: String(row.section_id),
      student: String(row.student),
      admissionNo: String(row.admission_no),
      section: String(row.section),
      roll: Number(row.roll),
      papers: results,
      total,
      maximum,
      percent: Math.round(percent * 10) / 10,
      grade: gradeFor(percent, bands),
      passed: results.every((r) => r.passed),
      attendance: attendance.days ? attendance : null,
    }
  })
  return { cards, papers: papers.length, missing: missingMarks }
}

export async function examResults(tx: Tx, key: string): Promise<ExamResults> {
  await requireAccess(tx, 'roster')
  const exam = await readExam(tx, key)
  if (exam.published) {
    // Row security limits a class teacher to their own section.
    const { rows } =
      await tx.execute(sql`SELECT card FROM campus.report_cards WHERE exam_id=${exam.id} AND issue=${exam.issue}
        ORDER BY card->>'section',(card->>'roll')::int,card->>'student'`)
    return {
      published: true,
      issue: exam.issue,
      missing: 0,
      cards: rows.map((row) => row.card as ReportCard),
    }
  }
  await requireAccess(tx, 'manageAcademics')
  const { cards, missing: left } = await draftCards(tx, exam)
  return { published: false, issue: exam.issue, missing: left, cards }
}

export async function publishExam(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const { version } = examVersion.parse(input)
  await holdRoster(tx)
  await lockExams(tx)
  const exam = await readExam(tx, key)
  if (exam.published && exam.version === version + 1) return { issue: exam.issue }
  if (exam.version !== version) throw conflict()
  if (exam.published) throw new Problem(409, 'These results are already published.')
  const draft = await draftCards(tx, exam)
  if (!draft.papers) throw new Problem(409, 'Add a paper before publishing.')
  if (!draft.cards.length) throw new Problem(409, 'No students are placed in this class yet.')
  if (draft.missing)
    throw new Problem(
      409,
      `${draft.missing} ${draft.missing === 1 ? 'mark is' : 'marks are'} still missing. Enter a mark or absent for every student.`,
    )
  const issue = exam.issue + 1
  await tx.execute(sql`INSERT INTO campus.report_cards(school_id,exam_id,issue,enrolment_id,section_id,card,actor)
    SELECT campus.school_ctx(),${exam.id}::uuid,${issue}::int,(x->>'enrolmentId')::uuid,(x->>'sectionId')::uuid,x,campus.user_ctx()
    FROM jsonb_array_elements(${JSON.stringify(draft.cards)}::jsonb) x`)
  await tx.execute(
    sql`UPDATE campus.exams SET published=true,issue=${issue},version=version+1 WHERE id=${exam.id}`,
  )
  return { issue }
}

// Earlier report cards stay on file. Publishing again creates the next issue.
export async function withdrawExam(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const { version } = examVersion.parse(input)
  await lockExams(tx)
  const exam = await readExam(tx, key)
  if (!exam.published && exam.issue && exam.version === version + 1) return { ok: true }
  if (exam.version !== version) throw conflict()
  if (!exam.published) throw new Problem(409, 'These results are not published.')
  await tx.execute(
    sql`UPDATE campus.exams SET published=false,version=version+1 WHERE id=${exam.id}`,
  )
  return { ok: true }
}
