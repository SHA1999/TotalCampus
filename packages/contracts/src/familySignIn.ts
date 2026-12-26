import { z } from 'zod'
import { credentials, login } from './crm'

// What a family types to say who they are: a mobile number, an email, or the username or Student ID.
export const familyWho = z
  .string()
  .trim()
  .min(2)
  .max(200)
  .transform((value) => {
    const digits = value.replace(/[\s()-]/g, '').replace(/^(\+?91|0)(?=[6-9]\d{9}$)/, '')
    return /^[6-9]\d{9}$/.test(digits) ? digits : value.toLowerCase()
  })
  .refine(
    (value) =>
      /^[6-9]\d{9}$/.test(value) ||
      login.safeParse(value.split('@')[0]).success ||
      z.email().safeParse(value).success,
  )
const code = z
  .string()
  .trim()
  .regex(/^\d{6}$/)
// Keycloak's sign-in in progress, sealed by the API. Absent where the API signs people in itself.
const request = z.string().min(20).max(4000)
export const familyPassword = z.strictObject({
  request,
  who: familyWho,
  password: z.string().min(1).max(128),
})
export const familyCodeStart = z.strictObject({ who: familyWho })
export const familyCodeFinish = z.strictObject({ request, who: familyWho, code })
// Without a password the school makes one and shows it once.
export const familyRecovery = z.strictObject({
  who: familyWho,
  code,
  password: credentials.shape.password.optional(),
})
// The one-time link to new sign-in details. `digits` are the last four of the mobile number on file.
export const detailsLink = z.strictObject({
  token: z.string().min(20).max(200),
  digits: z
    .string()
    .trim()
    .regex(/^\d{4}$/)
    .optional(),
})

export type FamilyWays = {
  school: string
  // Whether the page has to be opened through Keycloak.
  keycloak: boolean
  password: boolean
  code: boolean
}
export type DetailsCheck = { school: string; people: string[]; digits: boolean }
export type SignInDetails = {
  school: string
  code: boolean
  // Shown once. Null when the school lets families sign in only with a code.
  people: { name: string; role: 'Parent' | 'Student'; login: string; password: string | null }[]
  // Partly hidden, so the parent knows which number and email also work.
  phone: string
  email: string
}

export const signInStates = [
  'Not sent',
  'Sending',
  'Sent',
  'Delivered',
  'Sent by hand',
  'Not delivered',
  'Link ended',
  'Details opened',
  'Signed in',
] as const
export type SignInState = (typeof signInStates)[number]
// How far a family's sign-in details have come.
export type SignInStatus = {
  login: string
  name: string
  role: 'Parent' | 'Student'
  guardianId: string | null
  studentId: string | null
  students: string[]
  state: SignInState
  channel: string | null
  // Why a message did not arrive.
  detail: string
  // When the state last changed.
  at: string | null
  ends: string | null
  lastSignIn: string | null
}
export const signInFilters = ['All', 'Not signed in', 'Needs attention'] as const
export const signInQuery = z.strictObject({
  q: z.string().trim().max(100).default(''),
  show: z.enum(signInFilters).default('All'),
  page: z.coerce.number().int().min(0).max(100000).default(0),
})
export type SignInPage = { rows: SignInStatus[]; total: number }
export const sendSignIn = z.strictObject({ login })
