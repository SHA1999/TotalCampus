import { z } from 'zod'
import type { PhonePlatform } from './notifications'

// The permanent ID of a school. It is part of usernames, web addresses and every record.
export const schoolId = z.string().regex(/^[a-z][a-z0-9-]{1,29}$/)
// What families type in the phone app. It only finds the school and protects nothing.
export const schoolCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{4,10}$/, 'A school code has 4 to 10 letters or numbers.')
// The directory's answer for one code.
export type SchoolEntry = {
  code: string
  name: string
  // Set only for a school with a server of its own.
  server: string | null
}
// One line of the offline sign-in form's list. It exists only on the computer that runs the demo.
export type LocalSchool = { id: string; name: string }
// What a school's server tells the phone app before anyone signs in.
export type AppSettings = {
  signIn: 'keycloak' | 'local'
  // An older app asks the person to update first.
  minimumVersion: string
  // The kinds of phones this server can send alerts to.
  alerts: PhonePlatform[]
}
const random = (shortest: number) =>
  z.string().regex(new RegExp(`^[A-Za-z0-9_-]{${shortest},128}$`))
export const appSignIn = z.object({
  school: schoolCode,
  state: random(22),
  // SHA-256 of the verifier, so only the app that started can finish.
  challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
})
export const appToken = z.strictObject({
  code: z.string().min(20).max(4000),
  verifier: random(43),
})
// Where the phone returns to the app. Android and iOS open the app for this scheme.
export const appReturn = 'campusweave://signed-in'
