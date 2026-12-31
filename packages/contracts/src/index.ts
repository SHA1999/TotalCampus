export * from './schools'
export * from './crm'
export * from './mailText'
export * from './reports'
export * from './parents'
export * from './students'
export * from './finance'
export * from './payments'
export * from './platform'
export * from './fleet'
export * from './stores'
export * from './schoolDay'
export * from './exams'
export * from './staff'
export * from './supplies'
export * from './shop'
export * from './buses'
export * from './services'
export * from './portal'
export * from './learning'
export * from './library'
export * from './ai'
export * from './security'
export * from './familySignIn'
export * from './admissions'
export * from './leads'
export * from './lists'
export * from './capture'
export * from './leadImport'
export * from './messaging'
export * from './enquiries'
export * from './workflow'
export * from './onboarding'
import { contactEmail, contactPhone, type CRM } from './crm'
import { schoolId } from './schools'
import { stages, sources } from './leads'
import { z } from 'zod'
import { gradeNumber } from './classes'
import { branchId } from './branches'
export * from './classes'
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
  grade: gradeNumber,
  source: z.enum(sources),
  // Null is not decided yet. Left out, it stays as it is, or a new lead gets the only branch.
  branchId: branchId.nullable().optional(),
  followUp: z.iso.date().nullable(),
  note: z.string().trim().max(500),
  // A parent, student or staff member who referred the family.
  referredBy: z.string().trim().max(120).optional(),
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
  // Refuse the lead when the same child is already one.
  checkTwin: z.boolean().optional(),
  // The parent staff recognised by the mobile number, so the child joins their other children.
  knownParent: z.uuid().nullable().optional(),
})
export const changeEnquiry = enquiry.extend({
  contactRevision: z.number().int().positive().optional(),
  grade: enquiry.shape.grade.nullable(),
  stage: z.enum(stages),
  // Required when the stage is Lost. Cleared when the lead is reopened.
  lostReason: z.string().trim().max(200).optional(),
  version: z.number().int().positive(),
})
export const sessionChoice = z.strictObject({ school: schoolId })
export type School = z.infer<typeof sessionChoice>['school']
export type Draft = z.input<typeof createEnquiry>
export type Edit = z.infer<typeof changeEnquiry>
export type Enquiry = Edit & {
  id: string
  created: string
  updated: string
  // The deal is won, and the admission case is making the student.
  won?: boolean
  // An admission case is under way, whether or not the deal is won yet.
  caseOpen?: boolean
  // Set when an ad or a tracked link brought the lead in.
  utmSource?: string
  utmMedium?: string
  referralReward?: 'None' | 'Due' | 'Paid'
  // Who wrote the note and when, on an open lead. No name means the system added it.
  noteBy?: string | null
  noteAt?: string
}
export type LeadEvent = { summary: string; created: string; actor: string | null }
// Letters and numbers, with single spaces or hyphens between words, such as Red House.
export const sectionName = z
  .string()
  .trim()
  .max(12)
  .regex(/^[a-zA-Z0-9]+([ -][a-zA-Z0-9]+)*$/)
  .toUpperCase()
export const createSection = z.strictObject({
  id: z.uuid(),
  year: z.number().int().min(2000).max(2100),
  grade: gradeNumber,
  name: sectionName,
  // The school's first branch when left out.
  branchId: branchId.optional(),
  capacity: z.number().int().min(1).max(999),
})
// The class, year and branch of a section are fixed, because its students, lessons and marks follow them.
export const editSection = z.strictObject({
  name: createSection.shape.name,
  capacity: createSection.shape.capacity,
  version: z.number().int().positive(),
})
export const removeSection = z.strictObject({ version: z.number().int().positive() })
const placed = z
  .array(z.strictObject({ id: z.uuid().toLowerCase(), version: z.number().int().positive() }))
  .min(1)
  .max(200, 'Choose up to 200 students at a time.')
  .refine((list) => new Set(list.map((s) => s.id)).size === list.length)
export const changeSectionStudents = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('add'),
    students: z
      .array(z.uuid().toLowerCase())
      .min(1)
      .max(200, 'Choose up to 200 students at a time.')
      .refine((list) => new Set(list).size === list.length),
  }),
  z.strictObject({
    action: z.literal('move'),
    sectionId: z.uuid().toLowerCase(),
    students: placed,
  }),
  z.strictObject({ action: z.literal('remove'), students: placed }),
])
export const changePlacement = z.strictObject({
  sectionId: z.uuid(),
  roll: z.number().int().min(1).max(999),
  version: z.number().int().nonnegative(),
})
// The roll number to give next in a section. It follows the highest one, so a number that someone
// gave up is only reused when none is left. Undefined when all 999 are in use.
export function nextRoll(used: Iterable<number>) {
  const rolls = new Set(used)
  const highest = Math.max(0, ...rolls)
  if (highest < 999) return highest + 1
  for (let roll = 1; roll < 999; roll++) if (!rolls.has(roll)) return roll
}
export const progressEnrolment = z.strictObject({
  requestId: z.uuid().toLowerCase(),
  sectionId: z.uuid().toLowerCase(),
  roll: z.number().int().min(1).max(999),
  version: z.number().int().positive(),
  kind: z.enum(['Promotion', 'Repeat']),
})
// Moves the chosen students of a section into the next academic year together.
export const promoteSection = z.strictObject({
  requestId: z.uuid().toLowerCase(),
  sectionId: z.uuid().toLowerCase(),
  kind: progressEnrolment.shape.kind,
  students: placed,
})
export type Section = z.infer<typeof createSection>
// Seats taken in a section, closed enrolments included.
export type SectionSeats = Omit<Section, 'branchId'> & {
  branchId: string
  // The name to show, with the branch after it in a school with several branches.
  label: string
  enrolled: number
  archived: number
  version: number
}
export type SectionEdit = z.input<typeof editSection>
export type SectionStudents = z.input<typeof changeSectionStudents>
export type SectionDraft = z.input<typeof createSection>
export type Placement = z.infer<typeof changePlacement>
export type PlacementEdit = z.input<typeof changePlacement>
export type Progression = z.input<typeof progressEnrolment>
export type SectionPromotion = z.input<typeof promoteSection>
export type AnnualRecord = {
  id: string
  year: number | null
  grade: number
  kind: 'Admission' | 'Promotion' | 'Repeat' | 'Readmission'
  active: boolean
  sectionId: string | null
  roll: number | null
}
export type Enrollment = {
  id: string
  studentId?: string
  enquiryId?: string
  student: string
  grade: number
  enrolled: string
  admissionNo: string
  course: string
  placement?: Placement
  // The branch the student studies at, for people who see the roster.
  branchId?: string
  history?: AnnualRecord[]
  amount?: number
  // Balance left on the admission charge after payments and concessions.
  due?: number
  paid?: boolean
}
export const apps = ['CRM', 'ERP', 'LMS', 'HRMS', 'Portal', 'Platform'] as const
export type App = (typeof apps)[number]
export type Permissions = {
  apps: App[]
  // What this server runs at all, whoever is signed in.
  installed: App[]
  profiles: import('./crm').Role[]
  schoolAdmin: boolean
  crmAdmin: boolean
  crmRead: boolean
  crmWrite: boolean
  roster: boolean
  manageAcademics: boolean
  fees: boolean
  payment: boolean
  hrManage: boolean
  hrStaff: boolean
  // Approves staff leave.
  hrLeave: boolean
  // Sees their own staff record.
  hrSelf: boolean
  // Sees their own children, or themselves, in the portal.
  family: boolean
  // Drives a school bus, and shares where it is from the phone app.
  driver: boolean
  // Opens classes as staff. The timetable decides which ones a teacher sees.
  teach: boolean
  lessons: boolean
  grade: boolean
  // Set for the company's own team, who run the owner portal and have no school of their own.
  platform: import('./platform').PlatformRole | null
}
export type Workspace = {
  permissions: Permissions
  assignments: { title: string; due: string; done: boolean }[]
  crm: CRM
  school: School
  name: string
  // The address and contacts printed under the school's name.
  letterhead: import('./school').Letterhead
  rules: import('./school').SchoolRules
  operator: string
  sections: SectionSeats[]
  branches: import('./branches').Branch[]
  // The signed-in person's own photo.
  photo?: string
  // Work waiting for this person, shown beside the page names.
  waiting: {
    followUps: number
    tasks: number
    late: number
    emails: number
    support: number
    supportLate: number
  }
}
export const id = z.uuid()
export type Lesson = { title: string; text: string; question: string }
export * from './notifications'
export * from './products'
export * from './crmToday'
export * from './photos'
export * from './school'
export * from './branches'
export * from './staffReports'
export * from './payDetails'
export * from './staffRecords'
