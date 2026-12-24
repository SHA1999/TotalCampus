// Leads that arrive without a staff member: the public enquiry form, ad lead webhooks and unknown callers.
import { z } from 'zod'
import type { PublicBranch } from './branches'
import { gradeNumber } from './classes'
import { contactEmail, contactPhone } from './crm'
import { sources } from './leads'

const name = z.string().trim().min(2).max(80)
const tag = z.string().trim().max(100).default('')
export const capturedLead = z
  .strictObject({
    id: z.uuid(),
    student: name,
    guardian: name,
    phone: contactPhone.default(''),
    email: contactEmail.default(''),
    // Ads and callers often do not say. The public form always asks.
    grade: gradeNumber.nullable(),
    source: z.enum(sources).default('Website'),
    note: z.string().trim().max(500).default(''),
    // Asked by the public form when the school has several branches.
    branch: z.uuid().toLowerCase().optional(),
    campaign: z.string().trim().max(80).default(''),
    utmSource: tag,
    utmMedium: tag,
    // Left empty by people. Bots that fill every box are turned away.
    website: z.literal('').default(''),
  })
  .refine((v) => v.phone || v.email, {
    message: 'Enter a mobile number or an email address.',
    path: ['phone'],
  })
export type CapturedLead = z.input<typeof capturedLead>
export type CaptureForm = {
  school: string
  open: boolean
  grades: number[]
  intro: string
  // The school also takes full applications online right now.
  applications: boolean
  branches: PublicBranch[]
}
export type CaptureSettings = {
  version: number
  open: boolean
  grades: number[]
  intro: string
  keySet: boolean
}
