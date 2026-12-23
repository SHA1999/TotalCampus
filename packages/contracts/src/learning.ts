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
export const fileCommand = z.strictObject({
  id,
  name: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .regex(/^[^/\\\p{Cc}]+$/u),
  bytes: z.number().int().min(1).max(fileLimits.staff),
})
export const partNumber = z.coerce.number().int().min(0).max(49)
// The files shown in one place, in order.
const files = z
  .array(id)
  .max(filesPerPlace)
  .refine((list) => new Set(list).size === list.length)
  .default([])

// A class is one subject for one section. Both IDs come from the timetable.
const inClass = { sectionId: id, subjectId: id }
// Version 0 creates the record.
const unit = { id, title: z.string().trim().min(2).max(120), version }
export const unitCommand = z.union([
  z.strictObject({ ...unit, ...inClass }),
  z.strictObject({ ...unit, courseId: id }),
])
export const courseLessonCommand = z.strictObject({
  id,
  unitId: id,
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().max(20000),
  link,
  files,
  published: z.boolean(),
  version,
})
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
export const workCommand = z.strictObject({
  id,
  ...inClass,
  kind: z.enum(workKinds),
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
    version,
  })
  .refine((c) => c.firstGrade <= c.lastGrade)
export const markCommand = z.strictObject({
  enrolmentId: id,
  marks: z.number().min(0).max(5000).multipleOf(0.01),
  feedback: z.string().trim().max(2000),
  version: z.number().int().positive(),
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
export type SubmitCommand = z.input<typeof submitCommand>
export type FileCommand = z.input<typeof fileCommand>
export type OnlineRoomCommand = z.input<typeof onlineRoomCommand>
export type PostCommand = z.input<typeof postCommand>
export type LearnerPostCommand = z.input<typeof learnerPostCommand>
export type BankCommand = z.input<typeof bankCommand>
export type CopyCommand = z.input<typeof copyCommand>
export type CourseCommand = z.input<typeof courseCommand>

export type FileRef = { id: string; name: string; kind: string; bytes: number }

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
  title: string
  due: string
  maximum: number
  minutes: number | null
  published: boolean
  version: number
  students: number
  submitted: number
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
  version: number
}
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
  joined: number
  completed: number
}
export type OpenCourse = CourseCard & {
  questions: QuizQuestion[]
  pass: number
  units: CourseUnit[]
  roster: {
    studentId: string
    student: string
    grade: number | null
    section: string | null
    finished: number
    best: number | null
    certificate: string | null
    completed: string | null
  }[]
}

export type Learners = { today: string; children: FamilyChild[] }
export type LearnerWork = {
  id: string
  subjectId: string
  subject: string
  kind: WorkKind
  title: string
  due: string
  maximum: number
  minutes: number | null
  submitted: string | null
  late: boolean
  marks: number | null
}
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
export type LearnerLesson = Omit<CourseLesson, 'published' | 'version'> & {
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
  joined: string | null
  attempts: number
  best: number | null
  certificate: CourseCertificate | null
}
export type LearnerOpenCourse = LearnerCourse & { questions: AskedQuestion[] }
