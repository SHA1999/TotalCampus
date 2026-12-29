import { z } from 'zod'
import { contactPhone, credentials, login } from './crm'
import { familyWho } from './familySignIn'
import type { Permissions, School } from './index'
import { schoolId } from './schools'

const school = schoolId
const password = credentials.shape.password
const mobile = contactPhone.pipe(z.string().regex(/^[6-9]\d{9}$/))
const code = z
  .string()
  .trim()
  .regex(/^\d{6}$/)

// A six-digit authenticator code or a recovery code such as abcd-efgh-jk.
export const twoStepCode = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(\d{6}|[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{2})$/)
export const twoStepLogin = z.strictObject({
  challenge: z.string().min(20).max(400),
  code: twoStepCode,
})
// A parent's mobile number or email, or a Student ID.
export const mobileStart = z.strictObject({ school, who: familyWho })
export const mobileFinish = z.strictObject({ school, who: familyWho, code })
export const resetStart = z.strictObject({ school, login })
export const resetFinish = z.strictObject({ school, login, code, password })
export const passwordChange = z.strictObject({ current: z.string().min(1).max(128), password })
export const recoveryPhoneChange = z.strictObject({
  current: z.string().min(1).max(128),
  phone: z.union([z.literal(''), mobile]),
})
export const passwordCheck = z.strictObject({ current: z.string().min(1).max(128) })
export const twoStepEnable = z.strictObject({ code })
export const accountChange = z.strictObject({
  change: z.enum(['unlock', 'resetTwoStep', 'endSessions']),
})
export const auditCategories = ['Sign-in', 'Account', 'Record', 'Download'] as const
export const auditQuery = z.strictObject({
  category: z.enum(auditCategories).optional(),
  person: login.optional(),
  before: z.coerce.number().int().positive().optional(),
})
export const auditDownload = auditQuery.omit({ before: true })
export const auditDownloadLimit = 10000

export type SignInResult = { token: string } | { challenge: string }
export type CodeSent = { message: string; preview?: string }
export type SessionMethod =
  | 'Password'
  | 'Password and code'
  | 'Mobile code'
  | 'Demo'
  | 'Keycloak'
  | 'Access token'
  | 'Phone app'
export type SignInSession = {
  id: string
  login: string
  name: string
  method: SessionMethod
  client: string
  created: string
  seen: string
  expires: string
  current: boolean
}
export type SecurityOverview = {
  // Who keeps the password and the two-step codes.
  provider: 'local' | 'keycloak'
  login: string
  name: string
  family: boolean
  admin: boolean
  twoStep: boolean
  pendingTwoStep: boolean
  recoveryPhone: string
  passwordChanged: string | null
  recoveryCodesLeft: number
  sessions: SignInSession[]
}
// What an app server needs to decide whether a page may open.
export type CurrentSession = {
  school: School
  login: string
  name: string
  permissions: Permissions
}
export type TwoStepSetup = { secret: string; uri: string }
export type AccountSecurity = {
  login: string
  name: string
  profiles: string[]
  active: boolean
  twoStep: boolean
  lockedUntil: string | null
  passwordChanged: string | null
  lastSignIn: string | null
  openSessions: number
}
export type AuditEntry = {
  id: number
  at: string
  actor: string | null
  category: (typeof auditCategories)[number]
  action: string
  subject: string | null
  entity: string | null
  record: string | null
  // The person the record is about, by the name they have now.
  about: string | null
  detail: Record<string, unknown>
  // Where a download came from.
  ip: string | null
}
export type AuditPage = { entries: AuditEntry[]; more: boolean }
export type SecurityAdmin = { accounts: AccountSecurity[]; sessions: SignInSession[] }
