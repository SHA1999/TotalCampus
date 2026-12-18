export * from './crm'
import { contactEmail, contactPhone, type CRM } from './crm'
import { z } from 'zod'
export const stages = ['New', 'Contacted', 'Visit scheduled', 'Applied', 'Admitted'] as const
export const sources = ['Website', 'Referral', 'Walk-in', 'Phone', 'Social media'] as const
export const grades = Array.from({ length: 12 }, (_, i) => 'Class ' + (i + 1))
export const temperatures = ['Unrated', 'Cold', 'Warm', 'Hot'] as const
const info = z.string().trim().max(120)
const profile = z.strictObject({
  birthDate: z.union([z.literal(''), z.iso.date()]),
  previousSchool: info,
  academicYear: info,
  relationship: info,
  alternatePhone: z.string().regex(/^(?:[6-9]\d{9})?$/),
  city: info,
  address: z.string().trim().max(300),
  temperature: z.enum(temperatures),
  campaign: info,
  interests: info,
})
const name = z.string().trim().min(2).max(80)
export const enquiry = z.strictObject({
  profile: profile.optional(),
  student: name,
  guardian: name,
  phone: contactPhone,
  email: contactEmail.optional(),
  grade: z.number().int().min(1).max(12),
  source: z.enum(sources),
  followUp: z.iso.date().nullable(),
  note: z.string().trim().max(500),
})
export const createEnquiry = enquiry.extend({
  id: z.uuid(),
  phone: contactPhone.default(''),
  note: enquiry.shape.note.default(''),
  followUp: enquiry.shape.followUp.default(null),
  contact: z
    .strictObject({
      email: contactEmail.optional(),
      opted: z.boolean().default(false),
      consent: z.boolean().default(false),
    })
    .optional(),
})
export const changeEnquiry = enquiry.extend({
  contactRevision: z.number().int().positive().optional(),
  stage: z.enum(stages),
  version: z.number().int().positive(),
})
export const sessionChoice = z.strictObject({ school: z.enum(['maple', 'cedar']) })
export type School = z.infer<typeof sessionChoice>['school']
export type Draft = z.input<typeof createEnquiry>
export type Edit = z.infer<typeof changeEnquiry>
export type Stage = (typeof stages)[number]
export type Enquiry = Edit & { id: string; created: string; updated: string }
export type Enrollment = {
  id: string
  enquiryId?: string
  student: string
  grade: number
  enrolled: string
  admissionNo: string
  course: string
  amount?: number
  paid?: boolean
  lessonComplete?: boolean
}
export const apps = ['CRM', 'ERP', 'LMS', 'HRMS'] as const
export type App = (typeof apps)[number]
export type Permissions = {
  apps: App[]
  profiles: import('./crm').Role[]
  schoolAdmin: boolean
  crmAdmin: boolean
  crmRead: boolean
  crmWrite: boolean
  roster: boolean
  fees: boolean
  payment: boolean
  lessons: boolean
  grade: boolean
}
export type Workspace = {
  permissions: Permissions
  assignments: { title: string; due: string; done: boolean }[]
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
