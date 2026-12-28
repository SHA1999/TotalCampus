import { z } from 'zod'

// Spaces and hyphens are how people write long numbers. An empty value means not recorded.
const number = (pattern: RegExp, message: string) =>
  z
    .string()
    .max(40)
    .transform((text) => text.replace(/[\s-]/g, '').toUpperCase())
    .pipe(z.string().refine((text) => !text || pattern.test(text), message))
export const payNumbers = {
  account: number(/^\d{9,18}$/, 'A bank account number has 9 to 18 digits.'),
  ifsc: number(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'An IFSC looks like HDFC0001234.'),
  // The fourth letter says whose PAN it is. P is a person.
  pan: number(/^[A-Z]{3}P[A-Z]\d{4}[A-Z]$/, 'The PAN of a person looks like ABCPD1234E.'),
  uan: number(/^\d{12}$/, 'A UAN has 12 digits.'),
  esi: number(
    /^\d{10}$/,
    'The ESI number of a person has 10 digits. The 17-digit code is the employer’s.',
  ),
}
// Version 0 adds them.
export const payDetailsCommand = z.strictObject({
  holder: z.string().trim().max(80),
  ...payNumbers,
  version: z.number().int().nonnegative(),
})
export type PayDetailsCommand = z.input<typeof payDetailsCommand>
export type PayDetails = Omit<z.output<typeof payDetailsCommand>, 'version'>
// Only the last four characters of each number, and the bank branch in full.
export type MaskedPayDetails = PayDetails & { updated: string }
export type FullPayDetails = PayDetails & {
  version: number
  // Another staff member is paid into the same account.
  shared: boolean
}
