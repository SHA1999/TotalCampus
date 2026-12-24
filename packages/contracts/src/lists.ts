import { z } from 'zod'
import type {
  Assignment,
  Contact,
  Duplicate,
  Interaction,
  Media,
  SequenceRun,
  Visit,
  Row,
} from './crm'
import type { Enquiry, Enrollment } from './index'
import { firstClass, gradeNumber, lastClass } from './classes'
import { sources, stages } from './leads'

// Long lists reach the browser one page at a time. The server filters, sorts and counts them.
const q = z.string().trim().max(140).default('')
const page = z.coerce.number().int().min(0).max(100_000).default(0)
const size = (usual: number, most: number) =>
  z.coerce.number().int().min(1).max(most).default(usual)
const grade = z.coerce.number().pipe(gradeNumber).optional()
const owner = z.string().max(80).optional()
const yes = z.literal('true').optional()

export const leadQuery = z.strictObject({
  section: z.enum(['Leads', 'Follow-ups']).default('Leads'),
  q,
  stage: z.enum(stages).optional(),
  // 0 finds leads whose class is not known.
  grade: z.coerce.number().int().min(firstClass).max(lastClass).optional(),
  source: z.enum(sources).optional(),
  // Or the leads whose branch nobody has chosen yet.
  branch: z.union([z.literal('none'), z.guid()]).optional(),
  owner,
  // Leads with a won deal that are not admitted yet.
  won: yes,
  // Returns the first leads of every stage instead of one page.
  board: yes,
  page,
  size: size(8, 200),
})
export type LeadPage = {
  rows: Enquiry[]
  total: number
  // How many leads match in each stage. Only a board has these.
  lanes?: Partial<Record<Enquiry['stage'], number>>
}
export type LeadSummary = {
  // Leads in the stage, and how many were added on each of the last 16 days, oldest first.
  total: { count: number; days: number[] }
  stages: Partial<Record<Enquiry['stage'], { count: number; days: number[] }>>
  ready: number
}

export const leadOptionQuery = z.strictObject({ q, free: yes, id: z.guid().optional() })
export type LeadOption = Pick<Enquiry, 'id' | 'student' | 'guardian' | 'grade'>

export const twinQuery = z.strictObject({
  student: z.string().trim().min(1).max(80),
  phone: z.string().max(10).default(''),
  email: z.string().trim().max(254).default(''),
})
// Someone else's lead has no id for staff who may open only their own.
export type LeadTwin = Pick<Enquiry, 'student' | 'stage' | 'created'> & {
  id: string | null
  owner: string
}

export const recordViews = [
  // Named leads with everything linked to them.
  'leads',
  'people',
  'organisations',
  'duplicates',
  'deals',
  'tasks',
  'calls',
  'inbox',
  'settings',
] as const
export const recordQuery = z.strictObject({
  view: z.enum(recordViews),
  leads: z
    .string()
    .max(4000)
    .transform((v) => v.split(','))
    .pipe(z.array(z.guid()).min(1).max(100))
    .optional(),
  q,
  tab: z.string().max(20).default('All'),
  owner,
  page,
  size: size(50, 500),
})
export type RecordQuery = z.input<typeof recordQuery>
export type CRMRecords = {
  view: RecordQuery['view']
  // The rows of this view, in order. The lists below also hold the records they refer to.
  ids: string[]
  total: number
  // Totals by deal stage, organisation, sequence or campaign, as the view needs.
  counts: Record<string, number>
  amounts: Record<string, number>
  enquiries: Enquiry[]
  contacts: Contact[]
  deals: (Row<'deal'> & { revision: number })[]
  tasks: (Row<'task'> & { done: boolean; revision: number })[]
  log: Interaction[]
  media: Media[]
  visits: Visit[]
  runs: SequenceRun[]
  assignments: Assignment[]
  duplicates: Duplicate[]
}
export const studentQuery = z.strictObject({
  q,
  grade,
  section: z.union([z.literal('pending'), z.guid()]).optional(),
  branch: z.guid().optional(),
  // Students who can join a section of this year: enrolled in it, or in no year yet.
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  page,
  size: size(8, 200),
})
// The first matches for a "Find a student" box.
export const findQuery = z.strictObject({ q })
export type GuardianOption = { id: string; name: string; phone: string; students: string[] }
export type StudentOption = {
  id: string
  name: string
  admissionNo?: string
  grade: number
  section?: string | null
}
export const loginQuery = z.strictObject({ role: z.enum(['Parent', 'Student']), q })
export const leaveQuery = z.strictObject({ page, size: size(50, 200) })
export const placeQuery = z.strictObject({
  view: z.enum(['Students', 'Past']).default('Students'),
  group: z.guid().optional(),
  q,
  page,
  size: size(50, 200),
})
export const certificateQuery = z.strictObject({
  view: z.enum(['Students', 'Issued', 'ID cards']).default('Students'),
  q,
  // A class and section for ID cards, as grade:section.
  group: z
    .string()
    .regex(/^\d{1,2}:([0-9a-f-]{36})?$/)
    .optional(),
  page,
  size: size(25, 200),
})
export type StudentPage = { rows: Enrollment[]; total: number }
// Money is in paise and only present for staff who see fees.
export type StudentSummary = {
  students: number
  placed: number
  courses: number
  unpaid?: number
  billed?: number
  due?: number
  // Admission fees of the students who still owe money.
  unpaidFees?: number
}

// The query part of an address. Empty choices are left out.
export function toQuery(values: Record<string, string | number | boolean | undefined>) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(values))
    if (value !== undefined && value !== '' && value !== false) query.set(key, String(value))
  const text = query.toString()
  return text && '?' + text
}
