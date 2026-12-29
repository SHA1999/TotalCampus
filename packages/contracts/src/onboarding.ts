import { z } from 'zod'
import { classNumbers, gradeNumber } from './classes'
import type { HistoryEntry, InstanceStatus, WorkflowTask } from './workflow'
import { paymentMethods } from './finance'
import type { PaymentGateway } from './payments'
import { parentName, parentNames, parentSide } from './parents'

const id = z.uuid().toLowerCase()
const version = z.number().int().nonnegative()
const name = z.string().trim().min(2).max(80)
const mobile = z
  .string()
  .trim()
  .regex(/^[6-9]\d{9}$/, 'Enter a 10 digit mobile number.')
const email = z.union([z.literal(''), z.email('Enter a valid email address.').max(120)])
const day = z.iso.date()

export const onboardingStates = [
  'Invited',
  'Collecting',
  'Verifying',
  'Review',
  'Corrections',
  'AwaitingPayment',
  'CreatingStudent',
  'Activating',
  'Completed',
  'Cancelled',
  'Rejected',
] as const
export type OnboardingState = (typeof onboardingStates)[number]
export const onboardingStateLabels: Record<OnboardingState, string> = {
  Invited: 'Link sent',
  Collecting: 'Filling in',
  Verifying: 'Checking',
  Review: 'Needs review',
  Corrections: 'Corrections asked',
  AwaitingPayment: 'Awaiting payment',
  CreatingStudent: 'Creating student',
  Activating: 'Activating',
  Completed: 'Admitted',
  Cancelled: 'Cancelled',
  Rejected: 'Rejected',
}
// These stages work on the family's form, so a case reaches them only after it was sent.
const formStages: readonly OnboardingState[] = [
  'Verifying',
  'Review',
  'AwaitingPayment',
  'CreatingStudent',
  'Activating',
  'Completed',
]
export const needsForm = (state: OnboardingState) => formStages.includes(state)
export const needsStudent = (state: OnboardingState) =>
  state === 'Activating' || state === 'Completed'
export const admissionTypes = ['New', 'Transfer', 'Returning'] as const
export type AdmissionType = (typeof admissionTypes)[number]
export const documentFormats = ['pdf', 'jpg', 'png'] as const
export const verificationModes = ['Auto', 'Manual', 'Provider'] as const
export const documentStatuses = [
  'Submitted',
  'Verified',
  'Rejected',
  'Correction requested',
  'Superseded',
] as const
export type DocumentStatus = (typeof documentStatuses)[number]
export const checkKinds = [
  'Completeness',
  'Format',
  'Expiry',
  'Consistency',
  'Duplicate student',
  'Provider',
] as const
export type CheckKind = (typeof checkKinds)[number]

// Settings. Student IDs look like SCH-2027-000001.
export const onboardingSettingsCommand = z.strictObject({
  idPrefix: z
    .string()
    .trim()
    .regex(/^[A-Z][A-Z0-9]{1,7}$/, 'Use 2 to 8 capital letters or digits, starting with a letter.'),
  idDigits: z.number().int().min(4).max(9),
  referencePrefix: z
    .string()
    .trim()
    .regex(/^[A-Z][A-Z0-9]{1,7}$/, 'Use 2 to 8 capital letters or digits, starting with a letter.'),
  linkDays: z.number().int().min(1).max(60),
  reminderDays: z.array(z.number().int().min(1).max(60)).max(5),
  paymentDays: z.number().int().min(1).max(30),
  identityCode: z.boolean(),
  alwaysReview: z.boolean(),
  // Send the form link by itself when a deal is won, or leave it to staff to copy or send.
  autoInvite: z.boolean().default(true),
  concessionLimit: z.number().int().min(0).max(100_000_000),
  retentionDays: z.number().int().min(30).max(3650),
  documentRetentionDays: z.number().int().min(30).max(3650),
  consentText: z.string().trim().min(20).max(2000),
  version,
})
export type OnboardingSettingsCommand = z.input<typeof onboardingSettingsCommand>
export type OnboardingSettings = Omit<OnboardingSettingsCommand, 'version'> & {
  version: number
  consentVersion: number
  nextStudentId: string
}

export const requirementCommand = z
  .strictObject({
    id,
    name,
    description: z.string().trim().max(300),
    mandatory: z.boolean(),
    formats: z.array(z.enum(documentFormats)).min(1),
    maxMegabytes: z.number().min(0.01).max(5),
    needsExpiry: z.boolean(),
    verification: z.enum(verificationModes),
    year: z.number().int().min(2000).max(2100).nullable(),
    grades: z.array(gradeNumber).max(classNumbers.length),
    admissionType: z.enum(admissionTypes).nullable(),
    position: z.number().int().min(1).max(99),
    active: z.boolean(),
    version,
  })
  .transform((r) => ({
    ...r,
    formats: [...new Set(r.formats)],
    grades: [...new Set(r.grades)].sort((a, b) => a - b),
  }))
export type RequirementCommand = z.input<typeof requirementCommand>
export type DocumentRequirement = Omit<RequirementCommand, 'maxMegabytes'> & { maxBytes: number }

// What the family fills in. A draft may be incomplete; submission checks the full shape.
const guardian = z.strictObject({
  name,
  relationship: z.string().trim().min(1).max(40),
  phone: mobile,
  email,
  occupation: z.string().trim().max(80),
})
const answered = (parent: string) =>
  parentName.nullish().transform((value, ctx) => {
    if (typeof value === 'string') return value
    ctx.addIssue(`Enter the ${parent}’s name, or choose Not available.`)
    return z.NEVER
  })
export const familyApplication = z
  .strictObject({
    student: z.strictObject({
      name,
      birthDate: day,
      gender: z.enum(['Female', 'Male', 'Other', 'Prefer not to say']),
      identityNumber: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^(?:[0-9A-Z]{8,16})?$/, 'Use 8 to 16 letters or digits for the identity number.'),
    }),
    // As on the birth certificate. Empty when the family chose Not available.
    parents: z.strictObject({ mother: answered('mother'), father: answered('father') }),
    // Whom the school contacts, the main contact first.
    guardians: z.array(guardian).min(1).max(2),
    address: z.string().trim().min(5, 'Enter the home address.').max(300),
    previousSchool: z.strictObject({
      name: z.string().trim().max(120),
      lastGrade: z.string().trim().max(20),
      board: z.string().trim().max(40),
    }),
    admissionType: z.enum(admissionTypes),
    medical: z.string().trim().max(300),
  })
  .superRefine((form, ctx) => {
    for (const g of form.guardians) {
      const side = parentSide(g.relationship)
      if (side && !form.parents[side === 'Mother' ? 'mother' : 'father'])
        ctx.addIssue(`Enter the ${side.toLowerCase()}’s name, because the school contacts them.`)
    }
  })
export type FamilyApplication = z.infer<typeof familyApplication>
export const draftCommand = z.strictObject({
  draft: z
    .record(z.string(), z.unknown())
    .refine((d) => JSON.stringify(d).length <= 16000, 'The form is too long.'),
  version,
})
export const familySubmitCommand = z.strictObject({ consent: z.literal(true), version })
export const linkOpen = z.strictObject({ token: z.string().min(20).max(300) })
export const linkVerify = z.strictObject({
  token: z.string().min(20).max(300),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6 digit code.'),
})
export const uploadQuery = z.strictObject({
  requirement: id,
  name: z.string().trim().min(1).max(160),
  expires: z.union([z.literal(''), day]).optional(),
})
// Staff steps on a case.
export const onboardingAction = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('approve'),
    version,
    // Said on purpose when the school has set no admission fee for the class.
    withoutFee: z.boolean().optional(),
    note: z.string().trim().max(300).optional(),
  }),
  z.strictObject({ action: z.literal('corrections'), version, note: z.string().trim().max(300) }),
  z.strictObject({
    action: z.literal('reject'),
    version,
    reason: z.string().trim().min(3).max(200),
  }),
  z.strictObject({
    action: z.literal('cancel'),
    version,
    reason: z.string().trim().min(3).max(200),
  }),
  z.strictObject({
    action: z.literal('concession'),
    version,
    amount: z.number().int().min(0).max(100_000_000),
    reason: z.string().trim().max(200),
  }),
  z.strictObject({
    action: z.literal('resolve'),
    version,
    check: id,
    note: z.string().trim().min(3).max(300),
  }),
  // A question about this family: is it the same child, is it the same parent.
  z.strictObject({
    action: z.literal('answer_match'),
    version,
    match: id,
    answer: z.enum(['Different child', 'Same child', 'Same parent', 'Same family', 'Not related']),
    note: z.string().trim().max(300).default(''),
  }),
  z.strictObject({ action: z.literal('resend'), version }),
  z.strictObject({ action: z.literal('share'), version }),
  // Staff fill in the form with a family at the office, after checking who they are in person.
  z.strictObject({ action: z.literal('fill_in'), version }),
  z.strictObject({ action: z.literal('give_code'), version }),
  // The class section the student joins. Null lets the system pick one with room.
  z.strictObject({ action: z.literal('place'), version, section: id.nullable() }),
  // A family that comes back continues the case that was cancelled or rejected.
  z.strictObject({ action: z.literal('reopen'), version }),
  // The branch the student joins. A section of another branch is cleared.
  z.strictObject({ action: z.literal('branch'), version, branch: id }),
  z.strictObject({ action: z.literal('activation'), version }),
  z.strictObject({ action: z.literal('retry'), version }),
  // A fee received at the school office. It is held as an advance, like an online payment.
  z
    .strictObject({
      action: z.literal('record_payment'),
      version,
      requestId: id,
      method: z.enum(paymentMethods),
      reference: z.string().trim().max(80),
      posted: day,
      amount: z.number().int().min(1).max(100_000_000),
    })
    .refine((p) => p.method === 'Cash' || p.reference.length >= 3, {
      message: 'Enter the UPI, cheque or transfer reference.',
      path: ['reference'],
    }),
  z.strictObject({ action: z.literal('pause'), version }),
  z.strictObject({ action: z.literal('resume'), version }),
  z.strictObject({
    action: z.literal('move'),
    version,
    to: z.enum(onboardingStates),
    reason: z.string().trim().min(3).max(200),
  }),
])
export type OnboardingAction = z.input<typeof onboardingAction>
export const documentDecision = z.strictObject({
  decision: z.enum(['Verified', 'Rejected', 'Correction requested']),
  reason: z.string().trim().max(300),
  version,
})
export type DocumentDecision = z.input<typeof documentDecision>
export const startOnboarding = z.strictObject({ lead: id })
// A family who walks in asking for admission. The desk opens the case on the spot;
// the lead behind it is made for them, so every admission still has one case.
export const walkInAdmission = z.strictObject({
  id,
  student: name,
  guardian: name,
  relationship: z.string().trim().max(40).default(''),
  parents: parentNames.optional(),
  phone: mobile,
  email: email.default(''),
  grade: gradeNumber,
  // The academic year the student joins. Left out, it is the year the school admits for.
  year: z.number().int().min(2000).max(2100).optional(),
  // Needed when the school has several branches, unless a section already says which one.
  branch: id.nullable().default(null),
  section: id.nullable().default(null),
  // The parent staff recognised by the mobile number, so the child joins their other children.
  knownParent: id.nullable().optional(),
})
export type WalkInAdmission = z.input<typeof walkInAdmission>

export const findFamily = z.strictObject({
  phone: mobile,
  student: z.string().trim().max(80).default(''),
})
// A child the school knows. "left" is the last day of a child who is no longer here.
export type KnownChild = {
  id: string
  name: string
  number: string
  grade: number | null
  section: string | null
  branch: string | null
  left: string | null
}
export type KnownParent = { id: string; name: string; children: KnownChild[] }
export type FamilyLookup = {
  parents: KnownParent[]
  // Students with this number who may be the child being entered.
  same: Omit<KnownChild, 'id'>[]
  // Children of this number who are being admitted now.
  cases: { id: string; reference: string; student: string; grade: number }[]
}
// A question for staff before the case is approved. Without an answer it is open.
export type CaseMatch = {
  id: string
  name: string
  facts: string[]
  answeredBy: string | null
  note: string
} & (
  | (Omit<KnownChild, 'id'> & {
      kind: 'Student'
      reference: string
      answer: 'Different child' | 'Same child' | null
    })
  | {
      kind: 'Parent'
      phone: string
      // The name the family wrote for this number.
      given: string
      children: KnownChild[]
      answer: 'Same parent' | 'Same family' | 'Not related' | null
    }
)

export type OnboardingRow = {
  id: string
  // Where the family came from: a won lead, the admissions desk, or the reply to their enquiry.
  origin: 'Lead' | 'Desk' | 'Enquiry'
  reference: string
  student: string
  guardian: string
  grade: number
  year: number
  state: OnboardingState
  status: InstanceStatus
  error: string
  escalated: boolean
  slaDue: string | null
  openTasks: number
  studentNumber: string | null
  feeNet: number | null
  // The family has not had the link yet: nothing was delivered, copied by staff or opened.
  linkPending: boolean
  // The form is open, and the case is about to move on to Filling in.
  opening: boolean
  // Required documents the family has not sent, or has to send again.
  missingDocuments: string[]
  // Documents sent and not yet decided by staff or by an automatic check.
  toVerify: number
  // Questions about the family, such as whether this is the same child, that staff have not answered.
  questions: number
  // Admitted, but no class section has a place for the student yet.
  unplaced: boolean
  // Moved to Admitted by hand, so no student was created.
  studentMissing: boolean
  // The branch the student joins. Null when nobody has chosen among several.
  branch: string | null
  created: string
  updated: string
}
export type OnboardingMetrics = {
  converted: number
  pendingDocuments: number
  pendingVerification: number
  exceptions: number
  pendingPayment: number
  admitted: number
  failed: number
  studentsCreated: number
  needsPerson: number
  averageHours: number | null
  wonDeals: number
  conversionRate: number | null
  completionRate: number | null
}
export type OnboardingDashboard = {
  metrics: OnboardingMetrics
  rows: OnboardingRow[]
  canWrite: boolean
  canManage: boolean
  canConfigure: boolean
  // Connectors the school has for sending links. With none, staff copy links and send them themselves.
  channels: ('Email' | 'SMS' | 'WhatsApp')[]
  // Whether the school asks families for any document.
  asksDocuments: boolean
  // The academic years a walk-in family can join, and the one the school admits for.
  years: number[]
  year: number
  wonWithoutCase: { lead: string; student: string; grade: number | null; error: string }[]
}
export type CaseDocument = {
  id: string
  requirementId: string
  requirement: string
  name: string
  kind: string
  bytes: number
  expiresOn: string | null
  round: number
  status: DocumentStatus
  reason: string
  checks: { kind: CheckKind; result: 'Pass' | 'Fail' | 'Review'; detail: string }[]
  reviewer: string | null
  uploaded: string
  purged: boolean
  version: number
}
export type CaseCheck = {
  id: string
  round: number
  kind: CheckKind
  documentId: string | null
  result: 'Pass' | 'Fail' | 'Review'
  detail: string
  resolvedBy: string | null
  resolution: string
  // Nothing is left to do about it: it passed, staff reviewed it, or its document is verified.
  settled: boolean
  created: string
}
export type CaseMessage = {
  id: string
  purpose: string
  channel: string
  destination: string
  subject: string
  status: string
  detail: string
  created: string
}
export type CasePayment = {
  id: string
  gateway: string
  amount: number
  status: string
  note: string
  created: string
  paid: string | null
  expires: string | null
  // The payment on the student's bill, once there is one. Its receipt can be downloaded.
  receipt: string | null
}
export type FeeQuote = {
  plan: string | null
  lines: { name: string; amount: number }[]
  instalment: string | null
  total: number
}
export type OnboardingCase = OnboardingRow & {
  leadId: string
  applicationId: string | null
  admissionType: AdmissionType
  phone: string
  email: string
  submitted: FamilyApplication | null
  draft: Record<string, unknown>
  round: number
  identityLast4: string | null
  consented: string | null
  consentBy: string | null
  linkExpires: string
  // The form asks for a code, but no SMS service is connected to send it.
  codeUnavailable: boolean
  opened: string | null
  feeQuote: FeeQuote | null
  concession: number
  concessionReason: string
  admissionNo: string | null
  idCard: IdCard | null
  ended: string
  // The class section staff chose, and the sections of the case's year and class.
  section: string | null
  sections: { id: string; name: string; branch: string; seats: number; filled: number }[]
  version: number
  requirements: DocumentRequirement[]
  documents: CaseDocument[]
  checks: CaseCheck[]
  matches: CaseMatch[]
  // Parents the school already has under this number, until the student exists. Then the brothers and sisters.
  parents: KnownParent[]
  siblings: KnownChild[]
  // The student record that continues when a child comes back.
  returning: boolean
  messages: CaseMessage[]
  payments: CasePayment[]
  tasks: WorkflowTask[]
  timeline: HistoryEntry[]
  // Empty while the automation works on the case, so nobody decides on what is about to change.
  actions: string[]
  working: CaseWork | null
}
// What the automation is doing right now, for how long, and what went wrong if it tries again.
export type CaseWork = {
  step: 'checks' | 'approval' | 'corrections' | 'student'
  seconds: number
  problem: string
  retryAt: string | null
}
export type IdCard = {
  school: string
  name: string
  studentNumber: string
  admissionNo: string
  grade: string
  year: number
  guardianPhone: string
  issued: string
}

// What the family sees.
export type FamilyCase = {
  school: string
  reference: string
  state: OnboardingState
  student: string
  grade: number
  year: number
  editable: boolean
  prefill: Partial<FamilyApplication>
  draft: Record<string, unknown>
  submitted: boolean
  version: number
  consentText: string
  requirements: (DocumentRequirement & {
    document: {
      id: string
      name: string
      status: DocumentStatus
      reason: string
      expiresOn: string | null
    } | null
  })[]
  fee: { quote: FeeQuote | null; concession: number; net: number | null; paid: boolean }
  // Whether the school takes this fee online. Without it the family pays at the office.
  online: boolean
  payment: {
    orderId: string
    gateway: PaymentGateway
    keyId: string
    session: string | null
    live: boolean
    gatewayOrder: string
    amount: number
  } | null
  result: {
    studentNumber: string
    admissionNo: string
    idCard: IdCard | null
    parentSignIn: string
  } | null
  message: string
}
export type LinkOpened = {
  school: string
  maskedPhone: string
  // Set when the code goes by email instead of SMS.
  maskedEmail?: string
  needsCode: boolean
  // The school asks for a code but has no SMS service or email account to send it, so none was made.
  codeUnavailable?: boolean
  session?: string
  preview?: string
}
