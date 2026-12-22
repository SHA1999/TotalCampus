import { z } from 'zod'

// The browser crops every photo to a square of this many pixels before it is sent.
export const photoSize = 512
export const photoLimit = 300000

// Whose photo it is: "me", or a record such as "student:<id>".
export const photoOwner = z.union([
  z.literal('me'),
  z
    .string()
    .toLowerCase()
    .regex(
      /^(student|guardian|employee|lead|contact):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    ),
])
// Photo IDs by record, such as "student:<id>", "enrolment:<id>", "lead:<id>" or "login:<name>".
export type Photos = Record<string, string>
// Asks which of these records have a photo.
export const photoLookup = z.strictObject({
  who: z.array(z.string().max(120)).min(1).max(300),
})
