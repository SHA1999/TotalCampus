import type { MessageKind, NotificationEvent } from '@campus/contracts'

// What each email shows around the school's own wording: a picture, the facts and a button.
export type Art =
  | 'school'
  | 'form'
  | 'fees'
  | 'absence'
  | 'leave'
  | 'results'
  | 'notices'
  | 'messages'
  | 'bus'
  | 'arrival'
type Facts = Record<string, string>
export type Look = {
  art?: Art
  // A deep green header for the moments that matter. The others get a light one.
  deep?: true
  // One amount shown large, and the facts listed under the message, as [label, fact].
  amount?: [string, string]
  rows: [string, string][]
  // The button for the link in the message. 'portal' opens the parent portal instead.
  button?: (f: Facts) => string
  link?: string
  // Sentences that only repeat the rows.
  repeats?: (f: Facts) => string[]
  why: string
}

const student: [string, string] = ['Student', 'student']
const reference: [string, string] = ['Reference', 'reference']
const referred = (f: Facts) => [`Reference ${f.reference}.`]
const admission = 'You get this email because you applied for admission.'
const family = 'You get this email because you are listed as a guardian at the school.'
const portal = { link: 'portal', button: () => 'Open the parent portal', why: family }

export const messageLooks: Record<MessageKind, Look> = {
  Enquiry: {
    art: 'school',
    deep: true,
    rows: [],
    link: 'apply_link',
    button: () => 'Open the application form',
    why: 'You get this email because you wrote to the school.',
  },
  Invitation: {
    art: 'school',
    deep: true,
    rows: [student, ['Class', 'class'], ['Complete by', 'until'], reference],
    link: 'link',
    button: () => 'Open the admission form',
    repeats: referred,
    why: admission,
  },
  Reminder: {
    art: 'form',
    rows: [student, ['Complete by', 'until'], reference],
    link: 'link',
    button: () => 'Continue the form',
    repeats: referred,
    why: admission,
  },
  Corrections: {
    art: 'form',
    rows: [student, reference],
    link: 'link',
    button: () => 'Update the details',
    repeats: referred,
    why: admission,
  },
  Payment: {
    art: 'fees',
    deep: true,
    amount: ['Admission fee', 'amount'],
    rows: [student, ['Pay by', 'due'], reference],
    link: 'link',
    button: (f) => (f.amount ? 'Pay ' + f.amount : 'Pay the fee'),
    repeats: referred,
    why: admission,
  },
  'Payment failed': {
    art: 'fees',
    rows: [student, reference],
    link: 'link',
    button: () => 'Try the payment again',
    repeats: referred,
    why: admission,
  },
  Confirmation: {
    art: 'school',
    deep: true,
    rows: [
      student,
      ['Class', 'class'],
      ['Student ID', 'student_id'],
      ['Admission number', 'admission_number'],
      reference,
    ],
    link: 'password_link',
    button: () => 'See your sign-in details',
    repeats: (f) => [
      ...referred(f),
      `Student ID ${f.student_id}, admission number ${f.admission_number}.`,
    ],
    why: admission,
  },
  'Sign-in details': {
    art: 'form',
    deep: true,
    rows: [
      ['For', 'students'],
      ['Student ID', 'student_id'],
      ['Your username', 'username'],
      ['Link works until', 'until'],
    ],
    link: 'details_link',
    button: () => 'See your sign-in details',
    why: family,
  },
  Cancelled: { rows: [student, reference], repeats: referred, why: admission },
  'Review request': {
    art: 'messages',
    rows: [],
    link: 'review_link',
    button: () => 'Write a review',
    why: admission,
  },
}

export const alertLooks: Record<NotificationEvent, Look> = {
  Absence: { ...portal, art: 'absence', rows: [student, ['Date', 'date']] },
  'Leave decision': {
    ...portal,
    art: 'leave',
    rows: [student, ['From', 'from'], ['To', 'to'], ['Decision', 'status']],
  },
  'Fee due': {
    ...portal,
    art: 'fees',
    deep: true,
    amount: ['Amount due', 'amount'],
    rows: [student, ['Bill', 'bill'], ['Pay by', 'due']],
  },
  'Payment receipt': {
    ...portal,
    art: 'fees',
    deep: true,
    amount: ['Amount received', 'amount'],
    rows: [
      student,
      ['Bill', 'bill'],
      ['Paid by', 'method'],
      ['Reference', 'reference'],
      ['Date', 'date'],
    ],
  },
  'Result published': {
    ...portal,
    art: 'results',
    deep: true,
    rows: [student, ['Exam', 'exam']],
  },
  Notice: { ...portal, art: 'notices', deep: true, rows: [] },
  Message: { ...portal, art: 'messages', rows: [student, ['From', 'sender']] },
  'Bus near': {
    ...portal,
    art: 'bus',
    rows: [student, ['Route', 'route'], ['Stop', 'stop']],
  },
  'Bus arrived': {
    ...portal,
    art: 'arrival',
    rows: [student, ['Route', 'route'], ['Time', 'time']],
  },
}
