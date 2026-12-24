import { z } from 'zod'
import { contactEmail, contactPhone, login } from './crm'

const recordId = z.uuid().toLowerCase()
const version = z.number().int().positive()
const name = z.string().trim().min(2).max(80)
const relationship = z.string().trim().min(1).max(120)
const guardian = { name, phone: contactPhone, email: contactEmail }
export const guardianStatuses = ['Pending', 'Verified', 'Revoked'] as const
const status = z.enum(guardianStatuses)
const command = { requestId: recordId }

export const studentRecordCommand = z.discriminatedUnion('action', [
  z.strictObject({
    ...command,
    action: z.literal('student'),
    name,
    birthDate: z.union([z.literal(''), z.iso.date()]),
    version,
  }),
  z.strictObject({ ...command, action: z.literal('create'), ...guardian, relationship }),
  z.strictObject({ ...command, action: z.literal('link'), guardianId: recordId, relationship }),
  z.strictObject({
    ...command,
    action: z.literal('guardian'),
    guardianId: recordId,
    ...guardian,
    version,
  }),
  z.strictObject({
    ...command,
    action: z.literal('relationship'),
    guardianId: recordId,
    relationship,
    status,
    linkVersion: version,
  }),
  // Links a portal sign-in to a guardian, or to the student when there is no guardian.
  z.strictObject({
    ...command,
    action: z.literal('portal'),
    guardianId: recordId.nullable(),
    login: login.nullable(),
    // The sign-in shown before this change.
    current: login.nullable(),
  }),
])
export type StudentRecordCommand = z.infer<typeof studentRecordCommand>

export type GuardianRecord = {
  id: string
  name: string
  phone: string
  email: string
  version: number
  relationship: string
  status: (typeof guardianStatuses)[number]
  linkVersion: number
  studentCount: number
  login: string | null
}

export type StudentRecord = {
  id: string
  name: string
  birthDate: string
  version: number
  login: string | null
  /** The lead of the student's admission case, for people who may open its documents. */
  admissionCase: string | null
  guardians: GuardianRecord[]
}
