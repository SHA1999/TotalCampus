import { z } from 'zod'
import type { CertificateNames } from './parents'
import type { PublicBranch } from './branches'
import { classNumbers, gradeNumber } from './classes'
import { contactEmail } from './crm'

const id = z.uuid().toLowerCase()
const version = z.number().int().nonnegative()
const name = z.string().trim().min(2).max(80)
const mobile = z
  .string()
  .trim()
  .regex(/^[6-9]\d{9}$/, 'Enter a 10 digit mobile number.')
const grade = gradeNumber

export const applicationStatuses = [
  'Submitted',
  'Interview',
  'Waitlisted',
  'Offered',
  'Accepted',
  'Admitted',
  'Declined',
  'Rejected',
  'Withdrawn',
] as const
export type ApplicationStatus = (typeof applicationStatuses)[number]
export const feeStatuses = ['Not required', 'Due', 'Paid', 'Waived'] as const
export type FeeStatus = (typeof feeStatuses)[number]
export const documentKinds = [
  'Birth certificate',
  'Previous report card',
  'Transfer certificate',
  'Photo',
  'Address proof',
  'Other',
] as const
export const slotKinds = ['Interview', 'Test'] as const
export type SlotKind = (typeof slotKinds)[number]
export const certificateKinds = ['Bonafide', 'Transfer'] as const
export type CertificateKind = (typeof certificateKinds)[number]

// The public form. Documents are listed by name until the shared upload service is available.
export const applicationForm = z.strictObject({
  id,
  student: name,
  birthDate: z.iso.date(),
  grade,
  // Asked when the school has several branches.
  branch: id.optional(),
  guardian: name,
  relationship: z.string().trim().min(1).max(40),
  phone: mobile,
  email: contactEmail.pipe(z.string().max(120)),
  address: z.string().trim().max(300),
  previousSchool: z.string().trim().max(120),
  previousAdmission: z.string().trim().max(20),
  documents: z
    .array(z.strictObject({ kind: z.enum(documentKinds), name: z.string().trim().min(1).max(120) }))
    .max(10),
  note: z.string().trim().max(500),
})
export type ApplicationForm = z.input<typeof applicationForm>

export const applicationLookup = z.strictObject({
  reference: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^APP-20\d\d-\d{1,6}$/, 'Enter the reference, for example APP-2027-12.'),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8}$/, 'Enter the 8 character access code.'),
})
export const applicationAnswer = applicationLookup.extend({
  answer: z.enum(['Accepted', 'Declined', 'Withdrawn']),
})

export type AdmissionForm = {
  school: string
  open: boolean
  year: number
  grades: number[]
  fee: number
  instructions: string
  branches: PublicBranch[]
}
export type SubmittedApplication = { reference: string; code: string; fee: number }
export type ApplicationProgress = {
  reference: string
  student: string
  grade: number
  status: ApplicationStatus
  feeStatus: FeeStatus
  fee: number
  slot: { kind: SlotKind; starts: string; place: string } | null
  offerExpires: string | null
  waitlist: number | null
}

export const admissionSettings = z.strictObject({
  open: z.boolean(),
  year: z.number().int().min(2000).max(2100),
  grades: z.array(grade).max(classNumbers.length),
  fee: z.number().int().min(0).max(10_000_000),
  instructions: z.string().trim().max(1000),
  version,
})
export type AdmissionSettings = z.input<typeof admissionSettings>

export const slotCommand = z.strictObject({
  id,
  kind: z.enum(slotKinds),
  // Local date and time in Asia/Kolkata.
  starts: z.string().regex(/^20\d\d-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/),
  place: z.string().trim().min(2).max(80),
  capacity: z.number().int().min(1).max(200),
  active: z.boolean(),
  version,
})
export type SlotCommand = z.input<typeof slotCommand>

const step = { version: z.number().int().positive() }
export const applicationCommand = z.discriminatedUnion('action', [
  z.strictObject({
    ...step,
    action: z.literal('fee'),
    feeStatus: z.enum(['Paid', 'Waived', 'Due']),
    reference: z.string().trim().max(60),
  }),
  z.strictObject({ ...step, action: z.literal('slot'), slotId: id.nullable() }),
  z.strictObject({ ...step, action: z.literal('assess'), assessment: z.string().trim().max(500) }),
  z.strictObject({ ...step, action: z.literal('offer'), expires: z.iso.date() }),
  z.strictObject({ ...step, action: z.literal('waitlist') }),
  z.strictObject({
    ...step,
    action: z.literal('reject'),
    reason: z.string().trim().min(2).max(200),
  }),
  // Staff record an answer the family gave by phone or in person.
  z.strictObject({
    ...step,
    action: z.literal('answer'),
    answer: z.enum(['Accepted', 'Declined', 'Withdrawn']),
  }),
  // Hands the accepted application to the existing admission flow.
  z.strictObject({ ...step, action: z.literal('admit') }),
])
export type ApplicationCommand = z.input<typeof applicationCommand>

export type AdmissionSlot = {
  id: string
  kind: SlotKind
  starts: string
  place: string
  capacity: number
  booked: number
  active: boolean
  version: number
}
export type Application = {
  id: string
  reference: string
  student: string
  birthDate: string
  grade: number
  guardian: string
  relationship: string
  phone: string
  email: string
  address: string
  previousSchool: string
  previousAdmission: string
  documents: { kind: string; name: string }[]
  note: string
  status: ApplicationStatus
  feeStatus: FeeStatus
  feeReference: string
  slotId: string | null
  assessment: string
  offerExpires: string | null
  enquiryId: string | null
  // Null when nobody has chosen among several.
  branchId: string | null
  waitlist: number | null
  version: number
  created: string
}
export type ApplicationDetail = Application & {
  history: { action: string; actor: string | null; created: string }[]
  matches: {
    studentId: string
    admissionNo: string
    name: string
    grade: number | null
    leftOn: string | null
    reason: string
  }[]
}
export type ApplicationDesk = {
  today: string
  canWrite: boolean
  settings: Required<AdmissionSettings>
  slots: AdmissionSlot[]
  applications: Application[]
}

// Bulk import. Each row is checked on its own; nothing is saved while any row has an error.
const csvRows = z
  .array(z.record(z.string(), z.string().max(500)))
  .min(1)
  .max(500)
export const importCommand = z.strictObject({
  kind: z.enum(['students', 'staff', 'dues']),
  rows: csvRows,
  commit: z.boolean(),
  requestId: id,
  // The day the balances are for, which only a file of previous dues has.
  posted: z.iso.date().optional(),
})
export type ImportCommand = z.input<typeof importCommand>
export type ParsedImport = z.output<typeof importCommand>
export type ImportResult = {
  total: number
  valid: number
  errors: { row: number; message: string }[]
  saved: number
}
export const importColumns = {
  students: [
    'student',
    'birthDate',
    'grade',
    'motherName',
    'fatherName',
    'guardian',
    'relationship',
    'phone',
    'email',
  ],
  // Only the school office can fill these, and every one may be left out.
  office: [
    'admissionNo',
    'section',
    'roll',
    'gender',
    'bloodGroup',
    'address',
    'category',
    'medicalNotes',
  ],
  staff: ['code', 'name', 'designation', 'department', 'joined'],
  // Every one of these may be left out.
  staffMore: ['category', 'employment', 'branch', 'workPhone', 'workEmail'],
  dues: ['admissionNo', 'amount'],
  duesMore: ['student', 'dueDate', 'for'],
} as const

export const withdrawalCommand = z.strictObject({
  studentId: id,
  leftOn: z.iso.date(),
  reason: z.string().trim().min(2).max(200),
  conduct: z.string().trim().min(2).max(60),
})
export const certificateCommand = z.strictObject({
  id,
  studentId: id,
  kind: z.enum(certificateKinds),
  purpose: z.string().trim().max(120),
})
export const cancelCertificate = z.strictObject({
  reason: z.string().trim().min(2).max(200),
  version: z.number().int().positive(),
})
export type WithdrawalCommand = z.input<typeof withdrawalCommand>
export type CertificateCommand = z.input<typeof certificateCommand>

export type CertificateDetails = {
  school: string
  student: string
  admissionNo: string
  birthDate: string
  grade: number | null
  section: string | null
  year: number | null
  // Certificates issued before parents had names of their own list every guardian.
  guardians?: string[]
  gender?: string
  names?: CertificateNames
  admitted: string
  leftOn?: string
  reason?: string
  conduct?: string
  dues?: number
}
export type Certificate = {
  id: string
  studentId: string
  kind: CertificateKind
  serial: string
  purpose: string
  issued: string
  details: CertificateDetails
  cancelled: boolean
  cancelReason: string
  version: number
}
export type CertificateStudent = {
  id: string
  name: string
  admissionNo: string
  grade: number | null
  section: string | null
  sectionId: string | null
  roll: number | null
  guardianPhone: string
  birthDate: string
  gender: string | null
  leftOn: string | null
  dues: number
  names: CertificateNames
}
export type CertificateDesk = {
  today: string
  school: string
  // One page of the chosen view, and how many rows it has in all.
  students: CertificateStudent[]
  certificates: Certificate[]
  total: number
  // Classes and sections with current students. Only sent for ID cards.
  groups: { grade: number; section: string | null; sectionId: string | null }[]
}
