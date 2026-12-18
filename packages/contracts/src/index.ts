export * from './crm'
import type { CRM } from './crm'
import { z } from 'zod'
export const stages = ['New', 'Contacted', 'Visit scheduled', 'Applied', 'Admitted'] as const
export const sources = ['Website', 'Referral', 'Walk-in', 'Phone', 'Social media'] as const
export const grades = Array.from({ length: 12 }, (_, i) => 'Class ' + (i + 1))
const name = z.string().trim().min(2).max(80)
export const enquiry = z.strictObject({
  student: name,
  guardian: name,
  phone: z.string().regex(/^[6-9]\d{9}$/),
  grade: z.number().int().min(1).max(12),
  source: z.enum(sources),
  followUp: z.iso.date().nullable(),
  note: z.string().trim().max(500),
})
export const createEnquiry = enquiry.extend({ id: z.uuid() })
export const changeEnquiry = enquiry.extend({
  stage: z.enum(stages),
  version: z.number().int().positive(),
})
export const sessionChoice = z.strictObject({ school: z.enum(['maple', 'cedar']) })
export type School = z.infer<typeof sessionChoice>['school']
export type Draft = z.infer<typeof createEnquiry>
export type Edit = z.infer<typeof changeEnquiry>
export type Stage = (typeof stages)[number]
export type Enquiry = Edit & { id: string; created: string; updated: string }
export type Enrollment = {
  id: string
  enquiryId: string
  student: string
  grade: number
  enrolled: string
  admissionNo: string
  course: string
  amount: number
  paid: boolean
  lessonComplete: boolean
}
export type Workspace = {
  crm: CRM
  school: School
  name: string
  operator: string
  enquiries: Enquiry[]
  students: Enrollment[]
}
export const id = z.uuid()
export type Lesson = { title: string; text: string; question: string }
export const zLessonAnswer = z.strictObject({ answer: z.number().int() })
