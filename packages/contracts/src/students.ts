import { z } from 'zod'
import type { KnownChild } from './onboarding'
import type { SignInStatus } from './familySignIn'
import { contactEmail, contactPhone, login } from './crm'
import { parentNames, type ParentNames } from './parents'

const recordId = z.uuid().toLowerCase()
const version = z.number().int().positive()
const name = z.string().trim().min(2).max(80)
const relationship = z.string().trim().min(1).max(120)
const guardian = { name, phone: contactPhone, email: contactEmail }
export const guardianStatuses = ['Pending', 'Verified', 'Revoked'] as const
const status = z.enum(guardianStatuses)
const command = { requestId: recordId }

export const genders = ['Female', 'Male', 'Other'] as const
export const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const
export const categories = ['General', 'OBC', 'SC', 'ST', 'EWS', 'Other'] as const
// A number from before the school used this app. TC- numbers are given by the app.
export const ownAdmissionNo = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9/.-]{0,19}$/)
  .refine((x) => !/^TC-\d+$/.test(x))
// Empty means not recorded.
export const studentDetails = z.strictObject({
  gender: z.enum(['', ...genders]),
  bloodGroup: z.enum(['', ...bloodGroups]),
  address: z.string().trim().max(300),
  category: z.enum(['', ...categories]),
  medicalNotes: z.string().trim().max(500),
})
export type StudentDetails = z.infer<typeof studentDetails>

export const studentRecordCommand = z.discriminatedUnion('action', [
  z.strictObject({
    ...command,
    action: z.literal('student'),
    name,
    birthDate: z.union([z.literal(''), z.iso.date()]),
    // Left out when they do not change.
    details: studentDetails.optional(),
    parents: parentNames.optional(),
    // Null goes back to the number the app gave.
    ownAdmissionNo: ownAdmissionNo.nullable().optional(),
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
  // Sends sign-in details to a verified parent, or to the family for the student when there is no
  // guardian. A parent without a sign-in gets one first.
  z.strictObject({ ...command, action: z.literal('invite'), guardianId: recordId.nullable() }),
])
export type StudentRecordCommand = z.infer<typeof studentRecordCommand>

/** The one-time link shows the password. Null once the family opened it. */
export type LinkedSignIn = SignInStatus & { link: string | null }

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
  signIn: LinkedSignIn | null
}

export type StudentRecord = {
  id: string
  name: string
  birthDate: string
  version: number
  login: string | null
  signIn: LinkedSignIn | null
  details: StudentDetails
  parents: ParentNames
  admissionNo: string
  ownAdmissionNo: string | null
  /** The lead of the student's admission case, for people who may open its documents. */
  admissionCase: string | null
  guardians: GuardianRecord[]
  /** Children who share a parent with this student. */
  siblings: KnownChild[]
}
// Two records of one parent. The other children move to the record that is kept.
export const joinGuardians = z.strictObject({
  keep: recordId,
  join: z.array(recordId).min(1).max(20),
})
export type RepeatedGuardian = {
  phone: string
  // The first is the one to keep: it has a sign-in, or the most children.
  records: { id: string; name: string; login: boolean; students: string[] }[]
}
