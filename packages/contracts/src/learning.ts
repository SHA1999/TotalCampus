import { z } from 'zod'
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

// A class is one subject for one section. Both IDs come from the timetable.
const inClass = { sectionId: id, subjectId: id }
// Version 0 creates the record.
export const unitCommand = z.strictObject({
  id,
  ...inClass,
  title: z.string().trim().min(2).max(120),
  version,
})
export const courseLessonCommand = z.strictObject({
  id,
  unitId: id,
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().max(20000),
  link,
  published: z.boolean(),
  version,
})
export const moveCommand = z.strictObject({
  kind: z.enum(['unit', 'lesson']),
  id,
  direction: z.enum(['up', 'down']),
})
export const removeCommand = z.strictObject({
  kind: z.enum(['unit', 'lesson', 'work']),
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
  version,
})
export const quizQuestion = z
  .strictObject({
    prompt: z.string().trim().min(2).max(500),
    options: z.array(z.string().trim().min(1).max(200)).min(2).max(6),
    // The position of the correct option.
    answer: z.number().int().min(0).max(5),
    marks: z.number().int().min(1).max(100),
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
  published: z.boolean(),
  version,
})
export const markCommand = z.strictObject({
  enrolmentId: id,
  marks: z.number().min(0).max(5000).multipleOf(0.01),
  feedback: z.string().trim().max(2000),
  version: z.number().int().positive(),
})
export const progressCommand = z.strictObject({ done: z.boolean() })
export const submitCommand = z.strictObject({
  body: z.string().trim().max(10000),
  link,
  // One choice for each question, or null when it was left blank.
  answers: z.array(z.number().int().min(0).max(5).nullable()).max(50),
  version,
})
export const weekQuery = z.strictObject({ week: day.optional() })

export type UnitCommand = z.input<typeof unitCommand>
export type CourseLessonCommand = z.input<typeof courseLessonCommand>
export type LectureCommand = z.input<typeof lectureCommand>
export type QuizQuestion = z.infer<typeof quizQuestion>
export type WorkCommand = z.input<typeof workCommand>
export type MarkCommand = z.input<typeof markCommand>
export type SubmitCommand = z.input<typeof submitCommand>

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
  published: boolean
  version: number
  students: number
  submitted: number
  toMark: number
}
export type Teaching = {
  today: string
  closed: string | null
  lectures: Lecture[]
  classes: ClassCard[]
  work: WorkRow[]
}
export type CourseLesson = {
  id: string
  title: string
  body: string
  link: string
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
  submitted: string
  late: boolean
  marks: number | null
  feedback: string
  version: number
}
export type WorkDetail = WorkRow & {
  instructions: string
  questions: QuizQuestion[]
  teach: boolean
  roster: {
    enrolmentId: string
    student: string
    roll: number
    submission: Submission | null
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
}
export type LearnerLesson = Omit<CourseLesson, 'published' | 'version'> & { finished: boolean }
export type LearnerCourse = {
  units: { id: string; title: string; lessons: LearnerLesson[] }[]
}
export type LearnerWorkDetail = LearnerWork & {
  instructions: string
  // Correct answers appear after the due date, once the student has answered.
  questions: (Omit<QuizQuestion, 'answer'> & { answer: number | null })[]
  submission: Submission | null
  // A quiz closes after its due date.
  closed: boolean
}
