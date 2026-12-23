import { z } from 'zod'
import { gradeNumber } from './classes'

const id = z.uuid().toLowerCase()
const version = z.number().int().positive()
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

export const gradeScaleCommand = z.strictObject({
  version,
  bands: z
    .array(
      z.strictObject({
        minimum: z.number().int().min(0).max(100),
        grade: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z][A-Z0-9+-]{0,3}$/),
      }),
    )
    .min(2)
    .max(15),
})
export const examCommand = z.strictObject({
  id,
  year: z.number().int().min(2000).max(2100),
  grade: gradeNumber,
  name: z.string().trim().min(2).max(60),
})
// Version 0 adds the paper.
export const paperCommand = z.strictObject({
  id,
  subjectId: id,
  held: z.iso.date(),
  starts: time,
  ends: time,
  maximum: z.number().int().min(1).max(1000),
  pass: z.number().int().min(0).max(1000),
  version: z.number().int().nonnegative(),
})
export const examVersion = z.strictObject({ version })
export const markSheetCommand = z.strictObject({
  version: z.number().int().nonnegative(),
  marks: z
    .array(
      z
        .strictObject({
          enrolmentId: id,
          // Null with absent false means the mark is not entered yet.
          marks: z.number().min(0).max(1000).multipleOf(0.01).nullable(),
          absent: z.boolean(),
        })
        .refine((row) => !(row.absent && row.marks !== null)),
    )
    .min(1)
    .max(999),
})

export type GradeBand = { minimum: number; grade: string }
export type ExamCommand = z.input<typeof examCommand>
export type PaperCommand = z.input<typeof paperCommand>
export type MarkSheetCommand = z.input<typeof markSheetCommand>
export type ExamPaper = Omit<PaperCommand, 'version'> & { subject: string; version: number }
export type Exam = {
  id: string
  grade: number
  name: string
  published: boolean
  issue: number
  version: number
  papers: ExamPaper[]
  // Sections this person can enter marks for, with how many students are done.
  sheets: { paperId: string; sectionId: string; entered: number; students: number }[]
}
export type ExamList = {
  today: string
  year: number
  scale: { version: number; bands: GradeBand[] }
  exams: Exam[]
}
export type MarkSheet = {
  version: number
  // Why marks cannot be changed, such as published results.
  closed: string | null
  actor: string | null
  students: {
    enrolmentId: string
    student: string
    roll: number | null
    marks: number | null
    absent: boolean
  }[]
}
export type ReportCard = {
  enrolmentId: string
  sectionId: string
  student: string
  admissionNo: string
  section: string
  roll: number | null
  papers: {
    subject: string
    maximum: number
    pass: number
    marks: number | null
    absent: boolean
    grade: string | null
    passed: boolean
  }[]
  total: number
  maximum: number
  percent: number
  grade: string
  passed: boolean
  attendance: { attended: number; days: number } | null
}
export type ExamResults = {
  published: boolean
  issue: number
  // Marks still missing. Report cards can be published when this is zero.
  missing: number
  cards: ReportCard[]
}
