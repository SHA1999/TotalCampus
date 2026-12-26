import type { DocumentRequirement, FeeQuote, OnboardingState } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { missing } from '../base'

export type Settings = {
  idPrefix: string
  idDigits: number
  referencePrefix: string
  linkDays: number
  reminderDays: number[]
  paymentDays: number
  identityCode: boolean
  alwaysReview: boolean
  autoInvite: boolean
  concessionLimit: number
  retentionDays: number
  documentRetentionDays: number
  consentText: string
  consentVersion: number
  version: number
}
export const defaultSettings: Settings = {
  idPrefix: 'SCH',
  idDigits: 6,
  referencePrefix: 'ADM',
  linkDays: 14,
  reminderDays: [2, 5],
  paymentDays: 7,
  identityCode: true,
  alwaysReview: true,
  autoInvite: true,
  concessionLimit: 0,
  retentionDays: 180,
  documentRetentionDays: 365,
  consentText:
    "I confirm that the details and documents are correct and that I am the child's parent or legal guardian. I agree that the school may store and check them to process this admission, and keep them with the student record if the child is admitted.",
  consentVersion: 1,
  version: 0,
}
export async function settingsOf(tx: Tx): Promise<Settings> {
  const [s] = (
    await tx.execute(sql`SELECT id_prefix AS "idPrefix",id_digits AS "idDigits",reference_prefix AS "referencePrefix",
      link_days AS "linkDays",reminder_days AS "reminderDays",payment_days AS "paymentDays",identity_code AS "identityCode",
      always_review AS "alwaysReview",auto_invite AS "autoInvite",concession_limit::float8 AS "concessionLimit",retention_days AS "retentionDays",
      document_retention_days AS "documentRetentionDays",consent_text AS "consentText",consent_version AS "consentVersion",
      version FROM campus.onboarding_settings`)
  ).rows
  return s ? (s as unknown as Settings) : defaultSettings
}

export const pad = (n: number | bigint, digits: number) => String(n).padStart(digits, '0')
export const admissionNumber = (n: number | string) => 'TC-' + String(n).padStart(4, '0')
export const rupees = (paise: number) =>
  '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0 })
export const ended = (state: string) => ['Completed', 'Cancelled', 'Rejected'].includes(state)
export const familyEditable = (state: string) =>
  ['Invited', 'Collecting', 'Corrections'].includes(state)

export type CaseRow = {
  id: string
  reference: string
  lead_id: string
  receipt_id: string | null
  origin: 'Lead' | 'Desk' | 'Enquiry'
  section_id: string | null
  link_shared: string | null
  application_id: string | null
  year: number
  grade: number
  admission_type: string
  student: string
  guardian: string
  phone: string
  email: string
  prefill: Record<string, unknown>
  draft: Record<string, unknown>
  submitted: Record<string, unknown> | null
  round: number
  identity_sealed: Buffer | null
  identity_last4: string | null
  consent_version: number | null
  consented: string | null
  consent_by: string | null
  link_version: number
  link_expires: string
  code_hash: string | null
  code_expires: string | null
  code_attempts: number
  codes_sent: number
  verified_link: number | null
  // The mobile number the family proved with a code sent to it.
  phone_proved: string | null
  // A child who left and continues under the same student record.
  returning_student: string | null
  opened: string | null
  state: OnboardingState
  fee_quote:
    | (Omit<FeeQuote, 'lines'> & {
        planId?: string
        lines: { name: string; amount: number; account?: string; gst?: number }[]
      })
    | null
  concession: number
  concession_reason: string
  fee_net: number | null
  payment_order_id: string | null
  student_id: string | null
  student_number: string | null
  admission_no: number | null
  id_card: Record<string, unknown> | null
  completed: string | null
  ended: string
  version: number
  created: string
  updated: string
}
export async function caseOf(tx: Tx, id: string, lock = false): Promise<CaseRow> {
  const [c] = (
    await tx.execute(sql`SELECT *,concession::float8 AS concession,fee_net::float8 AS fee_net,link_expires::text,
      created::text,updated::text FROM campus.onboardings WHERE id=${id} ${lock ? sql`FOR UPDATE` : sql``}`)
  ).rows
  if (!c) throw missing()
  return c as unknown as CaseRow
}

// The requirements that apply to a case's year, class and kind of admission.
export async function requirementsFor(
  tx: Tx,
  c: { year: number; grade: number; admission_type: string },
): Promise<DocumentRequirement[]> {
  const { rows } =
    await tx.execute(sql`SELECT id,name,description,mandatory,formats,max_bytes AS "maxBytes",
    needs_expiry AS "needsExpiry",verification,year,grades,admission_type AS "admissionType",position,active,version
    FROM campus.document_requirements WHERE active AND (year IS NULL OR year=${c.year})
      AND (cardinality(grades)=0 OR ${c.grade}=ANY(grades))
      AND (admission_type IS NULL OR admission_type=${c.admission_type})
    ORDER BY position,lower(name)`)
  return rows as unknown as DocumentRequirement[]
}

export async function leadEvent(tx: Tx, lead: string, action: string) {
  await tx.execute(sql`INSERT INTO campus.events(school_id,enquiry_id,actor,action)
    VALUES(campus.school_ctx(),${lead},campus.user_ctx(),${action.slice(0, 200)})`)
}
