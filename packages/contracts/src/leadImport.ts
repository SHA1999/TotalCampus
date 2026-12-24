// Lists of leads uploaded from a file or pasted in, and lead downloads.
import { z } from 'zod'
import { firstClass, lastClass } from './classes'
import { sources } from './leads'

// One upload at a time, and this many rows in it. See docs/lead-import.md for how it was chosen.
export const leadImportLimit = 1000
// Uploaded rows a school may add in 24 hours.
export const leadImportDaily = 5000
export const leadDownloadLimit = 20000

const cell = z.string().max(500).default('')
export const leadImportRow = z.strictObject({
  guardian: cell,
  student: cell,
  phone: cell,
  email: cell,
  grade: cell,
  note: z.string().max(2000).default(''),
})
export const leadImportFields = ['guardian', 'student', 'phone', 'email', 'grade', 'note'] as const
export type LeadImportField = (typeof leadImportFields)[number]
export const leadImportCommand = z.strictObject({
  requestId: z.uuid().toLowerCase(),
  fileName: z.string().trim().min(1).max(160),
  origin: z.string().trim().min(2).max(120),
  source: z.enum(sources),
  campaign: z.string().trim().max(80),
  // Empty means the assignment rules choose.
  owner: z.string().trim().max(40),
  replyDays: z.number().int().min(1).max(30),
  automate: z.boolean(),
  // Also add people whose earlier lead was lost or admitted.
  includeClosed: z.boolean(),
  rows: z.array(leadImportRow).min(1).max(leadImportLimit),
})
export const leadImportCheck = leadImportCommand.pick({ rows: true })
export type LeadImportCommand = z.input<typeof leadImportCommand>
export type LeadImportStatus = 'Ready' | 'Repeat' | 'Closed' | 'Fix'
export type LeadImportRowResult = {
  // Position in the list, from 0.
  index: number
  status: LeadImportStatus
  reason: string
  // The lead this row repeats, when it is already in the CRM.
  lead?: string
  // The earlier row in the same list that this one repeats.
  twin?: number
}
// Rows that are ready are counted, not listed.
export type LeadImportCheck = { total: number; ready: number; rows: LeadImportRowResult[] }
export type LeadImportResult = LeadImportCheck & { saved: number }
export type LeadImport = {
  id: string
  fileName: string
  origin: string
  source: string
  campaign: string
  total: number
  saved: number
  by: string
  created: string
  canUndo: boolean
  undone: string | null
  removed: number | null
}
export const leadDownload = z.strictObject({
  // The ticked leads. Empty means every lead that matches the filter.
  leads: z.array(z.uuid()).max(1000),
  // The filters on the Leads page. Empty values match everything.
  filter: z.strictObject({
    q: z.string().trim().max(100),
    stage: z.string().max(40),
    // 0 finds leads whose class is not known.
    grade: z.number().int().min(firstClass).max(lastClass).nullable(),
    source: z.string().max(40),
    owner: z.string().max(40),
    // Only leads with a won deal that are waiting to be admitted.
    ready: z.boolean(),
  }),
})
export const leadFixDownload = z.strictObject({
  rows: z.number().int().min(1).max(leadImportLimit),
  fileName: leadImportCommand.shape.fileName,
})
export type LeadFixDownload = z.input<typeof leadFixDownload>
export type LeadDownload = z.input<typeof leadDownload>
export type LeadDownloadRow = {
  student: string
  guardian: string
  phone: string
  email: string
  grade: number | null
  stage: string
  source: string
  campaign: string
  owner: string
  created: string
  followUp: string | null
  note: string
}
