import { z } from 'zod'
import { gradeNumber } from './classes'
import type { FamilyChild } from './portal'

const id = z.uuid().toLowerCase()
const version = z.number().int().nonnegative()
const day = z.iso.date()
// A web address for a video, document or page. Other schemes could run code when opened.
const link = z
  .string()
  .trim()
  .max(500)
  .refine((value) => !value || /^https:\/\/[^\s/]+\.[^\s]+$/i.test(value))

export const workKinds = ['Assignment', 'Quiz'] as const
export type WorkKind = (typeof workKinds)[number]

// Uploads travel in parts of this size. Only the last part is shorter.
export const filePart = 4 * 1024 * 1024
export const fileLimits = { staff: 200 * 1024 * 1024, student: 25 * 1024 * 1024 } as const
export const filesPerPlace = 10
// File name endings that the server accepts. It checks the contents too.
export const fileTypes = {
  pdf: 'application/pdf',
  epub: 'application/epub+zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const
const fileName = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^/\\\p{Cc}]+$/u)
// Captions are text. An hour of speech is about 60 KB.
export const captionsLimit = 500_000
export const captionsCommand = z.strictObject({
  name: fileName,
  text: z.string().min(1).max(captionsLimit),
})
export const fileCommand = z.strictObject({
  id,
  name: fileName,
  bytes: z.number().int().min(1).max(fileLimits.staff),
})
export const partNumber = z.coerce.number().int().min(0).max(49)
// The files shown in one place, in order.
const filesUpTo = (most: number) =>
  z
    .array(id)
    .max(most)
    .refine((list) => new Set(list).size === list.length)
    .default([])
const files = filesUpTo(filesPerPlace)

// A class is one subject for one section. Both IDs come from the timetable.
const inClass = { sectionId: id, subjectId: id }
// Version 0 creates the record.
const unit = { id, title: z.string().trim().min(2).max(120), version }
export const unitCommand = z.union([
  z.strictObject({ ...unit, ...inClass }),
  z.strictObject({ ...unit, courseId: id }),
])
export const moveCommand = z.strictObject({
  kind: z.enum(['unit', 'lesson']),
  id,
  direction: z.enum(['up', 'down']),
})
export const removeCommand = z.strictObject({
  kind: z.enum(['unit', 'lesson', 'work', 'question', 'course']),
  id,
  version: z.number().int().positive(),
})
export const lectureCommand = z.strictObject({
  ...inClass,
  day,
  period: z.number().int().min(1).max(12),
  lessonId: id.nullable(),
  topic: z.string().trim().min(2).max(120),
  note: z.string().trim().max(2000),
  // Used instead of the usual link of the class.
  meeting: link.default(''),
  recording: link.default(''),
  files,
  version,
})
export const quizQuestion = z
  .strictObject({
    prompt: z.string().trim().min(2).max(500),
    options: z.array(z.string().trim().min(1).max(200)).min(2).max(6),
    // The position of the correct option.
    answer: z.number().int().min(0).max(5),
    marks: z.number().int().min(1).max(100),
    // Why the answer is right. Students see it together with the answer. Left out when empty.
    why: z
      .string()
      .trim()
      .max(500)
      .transform((x) => x || undefined)
      .optional(),
  })
  .refine((q) => q.answer < q.options.length && new Set(q.options).size === q.options.length)
// A lesson of a subject is always a page. A course can also teach with a video or with slides.
export const lessonKinds = ['Page', 'Video', 'Slides'] as const
export type LessonKind = (typeof lessonKinds)[number]
// A lesson can also hold its video or PDF, and a picture for each slide.
export const picturesPerLesson = 40
export const slideLooks = ['Plain', 'Green', 'Gold'] as const
const slide = z
  .strictObject({
    id,
    kind: z.literal('Slide'),
    title: z.string().trim().max(120),
    body: z.string().trim().max(1500),
    // A picture attached to the lesson.
    fileId: id.nullable(),
    look: z.enum(slideLooks),
  })
  .refine((x) => x.title || x.body || x.fileId, { message: 'Fill in every slide or remove it.' })
// A question the student must get right to go on, with as many tries as it takes.
const stepQuestion = z
  .strictObject({
    id,
    kind: z.literal('Question'),
    prompt: z.string().trim().min(2).max(500),
    options: z.array(z.string().trim().min(1).max(200)).min(2).max(6),
    answer: z.number().int().min(0).max(5),
    why: z.string().trim().max(500),
    // Seconds into a video, or the page of a PDF it follows. Null puts it where it is in the list.
    at: z.number().int().min(0).max(86400).nullable(),
  })
  .refine((q) => q.answer < q.options.length && new Set(q.options).size === q.options.length)
export const courseLessonCommand = z.strictObject({
  id,
  unitId: id,
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().max(20000),
  link,
  files: filesUpTo(filesPerPlace + picturesPerLesson + 1),
  published: z.boolean(),
  kind: z.enum(lessonKinds).default('Page'),
  // How long the lesson takes.
  minutes: z.number().int().min(1).max(600).nullable().default(null),
  // The uploaded video or PDF that the lesson is about. It is also in `files`.
  mediaId: id.nullable().default(null),
  steps: z
    .array(z.union([slide, stepQuestion]))
    .max(80)
    .refine((list) => new Set(list.map((x) => x.id)).size === list.length)
    .default([]),
  version,
})
export const lessonPlaceCommand = z.strictObject({
  place: z.string().max(40),
  percent: z.number().int().min(0).max(100),
})
export const stepAnswerCommand = z.strictObject({
  stepId: id,
  choice: z.number().int().min(0).max(5),
})
export const handInPlaces = ['School', 'App'] as const
export type HandInPlace = (typeof handInPlaces)[number]
export const workCommand = z.strictObject({
  id,
  ...inClass,
  kind: z.enum(workKinds),
  // Homework goes to school the next day, or is handed in here. A quiz is always answered here.
  handIn: z.enum(handInPlaces).default('App'),
  title: z.string().trim().min(2).max(120),
  instructions: z.string().trim().max(5000),
  due: day,
  // A quiz adds up the marks of its questions instead.
  maximum: z.number().int().min(1).max(1000),
  questions: z.array(quizQuestion).max(50),
  // A time limit, and a different question order for each student. Both are for quizzes.
  minutes: z.number().int().min(1).max(300).nullable().default(null),
  shuffle: z.boolean().default(false),
  // The lesson this quiz finishes, and whether answers show before the due date. Both are for quizzes.
  lessonId: id.nullable().default(null),
  reveal: z.boolean().default(false),
  files,
  published: z.boolean(),
  version,
})
export const onlineRoomCommand = z.strictObject({
  ...inClass,
  meeting: link,
  discussion: z.boolean(),
  version,
})
const body = z.string().trim().min(1).max(3000)
export const postCommand = z.strictObject({
  id,
  ...inClass,
  parentId: id.nullable(),
  announcement: z.boolean(),
  body,
})
export const learnerPostCommand = z.strictObject({ id, parentId: id.nullable(), body })
export const bankCommand = z.strictObject({
  id,
  ...inClass,
  topic: z.string().trim().max(80),
  question: quizQuestion,
  version,
})
export const copyCommand = z.strictObject(inClass)
const grade = gradeNumber
export const courseCommand = z
  .strictObject({
    id,
    title: z.string().trim().min(2).max(120),
    summary: z.string().trim().max(2000),
    firstGrade: grade,
    lastGrade: grade,
    published: z.boolean(),
    questions: z.array(quizQuestion).max(50),
    // The percentage that passes the final test.
    pass: z.number().int().min(1).max(100),
    // A mandatory course belongs to every student it is published to, and can have a last day.
    required: z.boolean().default(false),
    due: day.nullable().default(null),
    // Null publishes to every section in the range of classes, and an empty list to none.
    sectionIds: z.array(id).max(100).nullable().default(null),
    // Each lesson opens after the one before it.
    inOrder: z.boolean().default(false),
    category: z.string().trim().max(40).default(''),
    outcomes: z.array(z.string().trim().min(2).max(160)).max(8).default([]),
    coverId: id.nullable().default(null),
    version,
  })
  .refine((c) => c.firstGrade <= c.lastGrade)
  .refine((c) => c.required || !c.due)
export const learnerStatuses = ['Not started', 'In progress', 'Completed'] as const
export type LearnerStatus = (typeof learnerStatuses)[number]
export const courseLearnerQuery = z.strictObject({
  q: z.string().trim().max(140).default(''),
  status: z.enum([...learnerStatuses, 'Overdue']).optional(),
  page: z.coerce.number().int().min(0).max(100_000).default(0),
  size: z.coerce.number().int().min(1).max(100).default(25),
})
export const markCommand = z.strictObject({
  enrolmentId: id,
  marks: z.number().min(0).max(5000).multipleOf(0.01),
  feedback: z.string().trim().max(2000),
  version: z.number().int().positive(),
})
// Who brought their homework to school, or did not after all.
export const broughtCommand = z.strictObject({
  enrolmentIds: z.array(id).min(1).max(200),
  brought: z.boolean(),
})
export const progressCommand = z.strictObject({ done: z.boolean() })
const choices = z.array(z.number().int().min(0).max(5).nullable()).max(50)
export const submitCommand = z.strictObject({
  body: z.string().trim().max(10000),
  link,
  // One choice for each question, or null when it was left blank.
  answers: choices,
  files,
  version,
})
export const answersCommand = z.strictObject({ answers: choices })
export const weekQuery = z.strictObject({ week: day.optional() })

export type UnitCommand = z.input<typeof unitCommand>
export type CourseLessonCommand = z.input<typeof courseLessonCommand>
export type LectureCommand = z.input<typeof lectureCommand>
export type QuizQuestion = z.infer<typeof quizQuestion>
export type WorkCommand = z.input<typeof workCommand>
export type MarkCommand = z.input<typeof markCommand>
export type BroughtCommand = z.input<typeof broughtCommand>
export type SubmitCommand = z.input<typeof submitCommand>
export type FileCommand = z.input<typeof fileCommand>
export type CaptionsCommand = z.input<typeof captionsCommand>
export type OnlineRoomCommand = z.input<typeof onlineRoomCommand>
export type PostCommand = z.input<typeof postCommand>
export type LearnerPostCommand = z.input<typeof learnerPostCommand>
export type BankCommand = z.input<typeof bankCommand>
export type CopyCommand = z.input<typeof copyCommand>
export type CourseCommand = z.input<typeof courseCommand>

export type FileRef = { id: string; name: string; kind: string; bytes: number }
// Where to read a stored file, and the captions of a video that has them. Both addresses are signed.
export type FileAddress = { path: string; captions: { name: string; path: string } | null }

// A timetable period on a real date. Version 0 means the teacher has not written about it yet.
export type Lecture = {
  day: string
  period: number
  starts: string | null
  ends: string | null
  sectionId: string
  grade: number
  section: string
  subjectId: string
  subject: string
  teacher: string | null
  room: string | null
  topic: string
  note: string
  lessonId: string | null
  // The link set for this lecture alone. Families do not receive it.
  meeting: string
  online: boolean
  // Where to join. A student receives it on the day, and a parent never does.
  join: string
  recording: string
  files: FileRef[]
  version: number
}
export type ClosedDay = { day: string; name: string }
export type LectureWeek = {
  today: string
  // The Monday that starts this week.
  monday: string
  lectures: Lecture[]
  closed: ClosedDay[]
}
export type NextLecture = { day: string; starts: string; ends: string } | null

export type ClassCard = {
  sectionId: string
  grade: number
  section: string
  subjectId: string
  subject: string
  teachers: string[]
  // The signed-in person teaches this class.
  mine: boolean
  students: number
  lessons: number
  next: NextLecture
}
export type WorkRow = {
  id: string
  sectionId: string
  grade: number
  section: string
  subjectId: string
  subject: string
  kind: WorkKind
  handIn: HandInPlace
  title: string
  due: string
  maximum: number
  minutes: number | null
  published: boolean
  version: number
  students: number
  submitted: number
  // Answers in the app without marks. Homework that is only ticked needs none.
  toMark: number
  // The lesson a quiz finishes, and the average percentage of the marked answers.
  lessonId: string | null
  average: number | null
}
export type Teaching = {
  today: string
  closed: string | null
  lectures: Lecture[]
  classes: ClassCard[]
  work: WorkRow[]
  // Students' questions that no teacher has answered.
  questions: OpenQuestion[]
}
export type OpenQuestion = Pick<
  ClassCard,
  'sectionId' | 'grade' | 'section' | 'subjectId' | 'subject'
> & { id: string; student: string; body: string; created: string }
export type CourseLesson = {
  id: string
  title: string
  body: string
  link: string
  files: FileRef[]
  published: boolean
  kind: LessonKind
  minutes: number | null
  mediaId: string | null
  steps: LessonStep[]
  version: number
}
export type Slide = z.infer<typeof slide>
export type StepQuestion = z.infer<typeof stepQuestion>
export type LessonStep = Slide | StepQuestion
export type CourseUnit = { id: string; title: string; version: number; lessons: CourseLesson[] }
export type ClassDetail = ClassCard & {
  week: LectureWeek
  // What this person may do here.
  teach: boolean
  author: boolean
  mark: boolean
  room: { meeting: string; discussion: boolean; version: number }
  // Lessons that can be copied from last year, counted only while this year has none.
  previous: number
  units: CourseUnit[]
  work: WorkRow[]
  roster: {
    enrolmentId: string
    student: string
    roll: number
    finished: number
    submitted: number
    // Average of the marked work, or null before any is marked.
    percent: number | null
  }[]
}
export type Submission = {
  body: string
  link: string
  answers: (number | null)[]
  files: FileRef[]
  submitted: string
  // School means that the teacher ticked it.
  by: 'Student' | 'Parent' | 'School'
  late: boolean
  marks: number | null
  feedback: string
  version: number
}
export type WorkDetail = WorkRow & {
  instructions: string
  files: FileRef[]
  questions: QuizQuestion[]
  shuffle: boolean
  reveal: boolean
  lesson: { id: string; title: string } | null
  // Null until someone has taken the quiz.
  results: QuizResults | null
  // A timed quiz that someone has opened cannot change either.
  started: boolean
  teach: boolean
  roster: {
    enrolmentId: string
    student: string
    roll: number
    submission: Submission | null
  }[]
}

// How a class did in a quiz. A student whose marks were changed by hand counts with the new marks.
export type QuizResults = {
  taken: number
  students: number
  // Percentages of the total marks.
  average: number
  highest: number
  lowest: number
  // Students in each fifth of the marks, lowest first.
  spread: number[]
  // In the order of the quiz. `chosen` counts the students who picked each option.
  questions: { correct: number; blank: number; chosen: number[] }[]
}

export type BankQuestion = { id: string; topic: string; question: QuizQuestion; version: number }
export type Post = {
  id: string
  parentId: string | null
  announcement: boolean
  author: string
  staff: boolean
  mine: boolean
  // Empty once the post is removed.
  body: string
  created: string
  removed: boolean
}
// `post` says whether this person may write here.
export type Discussion = { post: boolean; posts: Post[] }

export type CourseCard = {
  id: string
  title: string
  summary: string
  firstGrade: number
  lastGrade: number
  published: boolean
  version: number
  lessons: number
  author: boolean
  required: boolean
  due: string | null
  category: string
  // The address of the picture on the card, below /api/.
  cover: string | null
  minutes: number
  // Who the course belongs to: everyone it is for when mandatory, or everyone who started it.
  learners: number
  joined: number
  completed: number
  overdue: number
}
export type OpenCourse = CourseCard & {
  questions: QuizQuestion[]
  pass: number
  inOrder: boolean
  outcomes: string[]
  coverId: string | null
  sectionIds: string[] | null
  // Sections of this year and later ones, to choose who the course is for.
  sections: { id: string; year: number; grade: number; name: string }[]
  // Students in the classes of this course now. Those without a section have a null one.
  sizes: { year: number; grade: number; sectionId: string | null; students: number }[]
  units: CourseUnit[]
}
// How many students a course is for with these sections, or with everyone in its classes.
// `leftOut` has the classes where a section is chosen for one year and none for a later year that has students.
export function courseReach(
  x: Pick<OpenCourse, 'sections' | 'sizes' | 'firstGrade' | 'lastGrade'>,
  sectionIds: string[] | null,
) {
  const sizes = x.sizes.filter((s) => s.grade >= x.firstGrade && s.grade <= x.lastGrade)
  const total = (rows: typeof sizes) => rows.reduce((n, s) => n + s.students, 0)
  if (!sectionIds) return { students: total(sizes), leftOut: [] }
  const chosen = x.sections.filter((s) => sectionIds.includes(s.id))
  const leftOut: { year: number; grade: number; students: number }[] = []
  for (const s of sizes) {
    const years = chosen.filter((c) => c.grade === s.grade).map((c) => c.year)
    if (!years.length || years.includes(s.year) || s.year < Math.min(...years)) continue
    const same = leftOut.find((l) => l.year === s.year && l.grade === s.grade)
    if (same) same.students += s.students
    else leftOut.push({ year: s.year, grade: s.grade, students: s.students })
  }
  return {
    students: total(sizes.filter((s) => s.sectionId && sectionIds.includes(s.sectionId))),
    leftOut: leftOut.sort((a, b) => a.year - b.year || a.grade - b.grade),
  }
}
export type CourseLearner = {
  studentId: string
  student: string
  grade: number | null
  section: string | null
  finished: number
  status: LearnerStatus
  // Past the last day, or finished after it.
  late: boolean
  opened: string | null
  best: number | null
  certificate: string | null
  completed: string | null
}
export type CourseLearnerPage = { rows: CourseLearner[]; total: number }

export type Learners = { today: string; children: FamilyChild[] }
export type LearnerWork = {
  id: string
  subjectId: string
  subject: string
  kind: WorkKind
  handIn: HandInPlace
  title: string
  due: string
  maximum: number
  minutes: number | null
  submitted: string | null
  late: boolean
  marks: number | null
}
// A quiz can no longer be answered after its due date. Homework in the app can still be handed in late.
// Homework for school is over after its day: only the teacher knows whether it was there.
type Due = Pick<LearnerWork, 'kind' | 'handIn' | 'due' | 'submitted'>
export const missed = (x: Due, today: string) => !x.submitted && x.kind === 'Quiz' && x.due < today
export const unchecked = (x: Due, today: string) =>
  !x.submitted && x.handIn === 'School' && x.due < today
export const waiting = (x: Due, today: string) =>
  !x.submitted && !missed(x, today) && !unchecked(x, today)
export type LearnerSubject = {
  subjectId: string
  subject: string
  teachers: string[]
  lessons: number
  finished: number
  next: NextLecture
}
export type Learning = {
  week: LectureWeek
  subjects: LearnerSubject[]
  work: LearnerWork[]
  announcements: {
    id: string
    subjectId: string
    subject: string
    author: string
    body: string
    created: string
  }[]
}
export type LessonQuiz = {
  id: string
  title: string
  due: string
  count: number
  maximum: number
  minutes: number | null
  submitted: string | null
  marks: number | null
  closed: boolean
}
export type LearnerLesson = Pick<CourseLesson, 'id' | 'title' | 'body' | 'link' | 'files'> & {
  finished: boolean
  quiz: LessonQuiz | null
}
export type LearnerCourse = {
  units: { id: string; title: string; lessons: LearnerLesson[] }[]
}
// `at` is the place of this question in the answers, whatever order it is shown in.
export type AskedQuestion = Omit<QuizQuestion, 'answer' | 'why'> & {
  at: number
  answer: number | null
  why?: string | null
}
export type LearnerWorkDetail = LearnerWork & {
  // Whether this sign-in can hand it in.
  answers: boolean
  instructions: string
  files: FileRef[]
  // Whether the right answers show before the due date, and the lesson this quiz finishes.
  reveal: boolean
  lesson: { id: string; title: string } | null
  // How many questions there are. A timed quiz lists them only after the student starts.
  count: number
  // Correct answers appear after the due date, or at once if the teacher chose that, and only once the student has answered.
  questions: AskedQuestion[]
  attempt: { answers: (number | null)[]; seconds: number } | null
  submission: Submission | null
  // A quiz closes after its due date.
  closed: boolean
}

export type CourseCertificate = { code: string; student: string; course: string; finished: string }
export type LearnerCourseCard = {
  id: string
  title: string
  summary: string
  lessons: number
  finished: number
  // The number of questions in the final test, and the percentage that passes it.
  test: number
  pass: number
  required: boolean
  due: string | null
  // Overdue, or finished after the last day.
  late: boolean
  inOrder: boolean
  category: string
  outcomes: string[]
  cover: string | null
  // Who made the course.
  by: string
  minutes: number
  videos: number
  slides: number
  opened: string | null
  joined: string | null
  attempts: number
  best: number | null
  certificate: CourseCertificate | null
}
// A question keeps its answer and reason to itself until the student gets it right.
export type AskedStep =
  | Slide
  | (Omit<StepQuestion, 'answer' | 'why'> & { answer: number | null; why?: string; done: boolean })
export type CoursePart = Omit<LearnerLesson, 'quiz'> & {
  kind: LessonKind
  minutes: number | null
  mediaId: string | null
  steps: AskedStep[]
  // Opens after the lessons before it. Only its title is sent.
  locked: boolean
  // Where the student stopped: seconds, a page or a slide. `seen` is the furthest point, as a percentage.
  place: string
  seen: number
}
export type StepResult = { right: boolean; answer?: number; why?: string | null }
export type LearnerOpenCourse = {
  units: { id: string; title: string; lessons: CoursePart[] }[]
  questions: AskedQuestion[]
}
