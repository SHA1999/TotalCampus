import { z } from 'zod'
import { gradeNumber } from './classes'
import { contactEmail } from './crm'
import { certificateParents } from './parents'

const line = (max: number) => z.string().trim().max(max)
// What a school prints under its name on receipts, report cards, certificates and payslips.
export const schoolProfileCommand = z.strictObject({
  address: line(200),
  // A landline or several numbers are fine here, so this is looser than a family's mobile number.
  phone: line(40).regex(/^[0-9+(),/ -]*$/),
  email: contactEmail,
  website: line(100),
  board: line(60),
  affiliation: line(40),
  // With a GST number, charges can carry a rate and bills show the tax inside them.
  gstin: line(15)
    .toUpperCase()
    .regex(
      /^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])?$/,
      'Check the GST number. It has 15 letters and digits.',
    ),
  // Students keep the admission number they had before the school used this app.
  ownAdmissionNumbers: z.boolean(),
  // One teacher may be the class teacher of several sections in a year.
  sharedClassTeachers: z.boolean(),
  // Up to this class a parent may hand in homework and join online classes for a child. Null means never.
  parentsHelpTo: gradeNumber.nullable().default(5),
  // The parents named on bonafide and transfer certificates.
  certificateParents: z.enum(certificateParents).default('Both'),
  version: z.number().int().nonnegative(),
})
export type SchoolProfileCommand = z.input<typeof schoolProfileCommand>
export type SchoolProfile = z.infer<typeof schoolProfileCommand>
export type SchoolRules = Pick<
  SchoolProfile,
  'ownAdmissionNumbers' | 'sharedClassTeachers' | 'parentsHelpTo'
>
export type Letterhead = Omit<
  SchoolProfile,
  'version' | 'certificateParents' | keyof SchoolRules
> & {
  // The saved logo, or nothing.
  logo: string | null
}

// A logo is made smaller in the browser before it is sent.
export const logoLimit = 300_000
export const logoBox = { width: 600, height: 240 }

// The ERP home page. A part is left out when the person's role does not cover it.
export type ErpToday = {
  today: string
  attendance?: {
    closed: string | null
    // Sections this person takes or oversees, and those with no register yet today.
    sections: number
    unmarked: { id: string; grade: number; name: string }[]
    // Students marked so far, and those of them in school.
    marked: number
    present: number
  }
  // Leave requests that wait for a decision.
  leave?: number
  // Family conversations with something new in them.
  messages?: number
  papers?: {
    id: string
    exam: string
    subject: string
    grade: number
    held: string
    starts: string
  }[]
  // Students who have no section yet.
  unplaced?: number
  money?: {
    collected: number
    outstanding: number
    overdue: number
    lowStock: number
    handOver: number
    supplierOverdue: number
  }
}
