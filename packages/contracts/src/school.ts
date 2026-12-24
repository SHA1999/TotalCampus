import { z } from 'zod'
import { contactEmail } from './crm'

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
  version: z.number().int().nonnegative(),
})
export type SchoolProfileCommand = z.input<typeof schoolProfileCommand>
export type SchoolProfile = z.infer<typeof schoolProfileCommand>
export type Letterhead = Omit<SchoolProfile, 'version'>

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
