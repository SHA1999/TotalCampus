import { z } from 'zod'
import { branchId } from './branches'

export const qualificationLevels = [
  'School',
  'Diploma',
  'Graduate',
  'Postgraduate',
  'Doctorate',
  'Teaching',
  'Other',
] as const
export const staffDocumentKinds = [
  'Employment contract',
  'Offer letter',
  'Identity proof',
  'Address proof',
  'Qualification certificate',
  'Experience certificate',
  'Police verification',
  'Medical certificate',
  'Other',
] as const
export const moveKinds = ['Promotion', 'Transfer', 'Role change'] as const
export const staffFileLimit = 5_000_000
// Reminders start this many days before a document ends.
export const reminderDays = 30

const id = z.uuid().toLowerCase()
const version = z.number().int().nonnegative()
const words = z.string().trim().min(2).max(100)
const role = z.string().trim().min(2).max(60)

export const staffBackgroundCommand = z.strictObject({
  qualifications: z
    .array(
      z.strictObject({
        level: z.enum(qualificationLevels),
        name: words,
        institution: z.string().trim().max(100),
        year: z.number().int().min(1950).max(2100).nullable(),
        result: z.string().trim().max(40),
      }),
    )
    .max(15),
  jobs: z
    .array(
      z.strictObject({
        employer: words,
        role: words,
        from: z.iso.date(),
        to: z.iso.date(),
        teaching: z.boolean(),
      }),
    )
    .max(20),
  subjects: z.array(role).max(15),
  version,
})
export const staffDocumentCommand = z.strictObject({
  id,
  kind: z.enum(staffDocumentKinds),
  title: words,
  // The first and last day of a contract, or the days a certificate was issued and expires.
  starts: z.iso.date().nullable(),
  ends: z.iso.date().nullable(),
  shared: z.boolean(),
  // The older document that a new one takes over from.
  renews: id.nullable(),
  version,
})
export const staffFileQuery = z.strictObject({ name: z.string().trim().min(1).max(160) })
export const staffMoveCommand = z.strictObject({
  id,
  kind: z.enum(moveKinds),
  effective: z.iso.date(),
  designation: role,
  department: role,
  // Left out when the branch stays the same. Null means the whole school.
  branchId: branchId.nullable().optional(),
  managerId: id.nullable(),
  note: z.string().trim().max(300),
  // The version of the staff record.
  version,
})

export type StaffBackgroundCommand = z.input<typeof staffBackgroundCommand>
export type StaffDocumentCommand = z.input<typeof staffDocumentCommand>
export type StaffMoveCommand = z.input<typeof staffMoveCommand>
export type StaffDocument = StaffDocumentCommand & {
  // A newer document took over, so the end of this one no longer matters.
  renewed: boolean
  file: { name: string; kind: string; bytes: number } | null
}
export type StaffMove = {
  id: string
  kind: (typeof moveKinds)[number]
  effective: string
  fromRole: string
  toRole: string
  fromDepartment: string
  toDepartment: string
  fromBranch: string | null
  toBranch: string | null
  note: string
}
export type StaffRecords = {
  background: StaffBackgroundCommand | null
  // Months of teaching here and before, counted once where jobs overlap. Null for somebody who never taught.
  teachingMonths: number | null
  // Null for HR users, who do not see documents.
  documents: StaffDocument[] | null
  // Newest first.
  moves: StaffMove[]
}
export type StaffCard = {
  id: string
  name: string
  code: string
  designation: string
  department: string
  branch: string | null
  bloodGroup: string
  emergency: string
}
