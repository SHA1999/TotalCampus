import { z } from 'zod'
import { classNumbers, classTitle, gradeNumber } from './classes'

// Answering an enquiry: what the family asks, the school's own answers and the fee quotation.
const id = z.uuid().toLowerCase()
const topic = z
  .string()
  .trim()
  .min(2)
  .max(60)
  .regex(/^[^\r\n]+$/)
const yearNumber = z.number().int().min(2000).max(2100)

// Topics that the system answers itself.
export const autoTopics = {
  open: 'Open for admission',
  documents: 'Documents',
  fees: 'Fee quotation',
} as const
// Topics that most families ask about. The school writes the answers.
export const commonTopics = [
  'Admission process',
  'Eligibility',
  'School bus',
  'School hours',
  'Visit to the school',
] as const

const known: Record<string, string[]> = {
  [autoTopics.open]: [
    'availability',
    'available',
    'vacancy',
    'vacancies',
    'vacant',
    'seat',
    'seats',
    'admission open',
    'admissions open',
    'admission is open',
    'admissions are open',
    'currently open',
    'still open',
    'open for',
  ],
  [autoTopics.documents]: ['document', 'documents', 'paperwork', 'certificates'],
  [autoTopics.fees]: [
    'fee',
    'fees',
    'quotation',
    'tuition',
    'cost',
    'costs',
    'charges',
    'how much',
    'price',
  ],
  'Admission process': [
    'process',
    'procedure',
    'how to apply',
    'how do i apply',
    'how can i apply',
    'how do we apply',
    'next steps',
    'steps',
  ],
  Eligibility: ['eligibility', 'eligible', 'criteria', 'age limit', 'age', 'cut off', 'cutoff'],
  'School bus': ['bus', 'buses', 'transport', 'transportation', 'van', 'pick up', 'pickup'],
  'School hours': ['timing', 'timings', 'school hours', 'what time', 'working hours'],
  'Visit to the school': ['visit', 'tour', 'come and see', 'see the school', 'see the campus'],
}
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[-\s]+/g, ' ')
const letters = /[\p{L}\p{N}]/u
function mentions(text: string, words: string) {
  const find = plain(words).trim()
  if (!find) return false
  for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + 1))
    if (!letters.test(text[at - 1] ?? ' ') && !letters.test(text[at + find.length] ?? ' '))
      return true
  return false
}

const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']
const spoken = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
]
const before = '(?:class|grade|std|standard)'
const patterns: [RegExp, (m: RegExpMatchArray) => number][] = [
  [new RegExp(`\\b${before}\\b[\\s.:-]*(\\d{1,2})(?!\\d|\\s*%)`, 'gi'), (m) => Number(m[1])],
  [
    new RegExp(`\\b(\\d{1,2})\\s*(?:st|nd|rd|th)\\s*(?:-\\s*)?${before}\\b`, 'gi'),
    (m) => Number(m[1]),
  ],
  // Only capitals, and never the word I: "In this class I would like …".
  [
    /\b(?:[Cc]lass|CLASS|[Gg]rade|[Ss]td|[Ss]tandard)[\s:-]*(XII|XI|X|IX|IV|VI{0,3}|I{1,3})\b(?!['’]|\s+(?:am|was|have|had|would|will|want|need|wish|can|could|do)\b)/g,
    (m) => roman.indexOf(m[1]) + 1,
  ],
  [
    new RegExp(`\\b(${spoken.join('|')})\\s+${before}\\b`, 'gi'),
    (m) => spoken.indexOf(m[1].toLowerCase()) + 1,
  ],
  [/\b(play\s?group|play\s?school)\b/gi, () => -4],
  [/\b(nursery)\b/gi, () => -3],
  [/\b(lkg|lower\s+k(?:g|indergarten)|kg\s*-?\s*1)\b/gi, () => -2],
  [/\b(ukg|upper\s+k(?:g|indergarten)|kg\s*-?\s*2)\b/gi, () => -1],
]
function classesIn(text: string) {
  const found: { grade: number; wanted: boolean }[] = []
  for (const [pattern, read] of patterns)
    for (const m of text.matchAll(pattern)) {
      const grade = read(m)
      if (!classNumbers.includes(grade)) continue
      const lead = text.slice(Math.max(0, m.index - 24), m.index)
      found.push({ grade, wanted: /\b(for|to|into|seeking)\s+(?:the\s+)?$/i.test(lead) })
    }
  return found
}
// One class, or none when the text names several and does not say which one is wanted.
function onlyClass(text: string) {
  const all = classesIn(text)
  for (const some of [all, all.filter((x) => x.wanted)]) {
    const grades = new Set(some.map((x) => x.grade))
    if (grades.size === 1) return [...grades][0]
  }
}

export type EnquiryAnswer = {
  id: string
  topic: string
  words: string[]
  body: string
  grades: number[]
  position: number
  version: number
}
// The school's answer to each topic for one class. An answer for the class comes before one for all.
export function answersFor(answers: EnquiryAnswer[], grade: number | null | undefined) {
  const best = new Map<string, EnquiryAnswer>()
  for (const a of answers) {
    if (a.grades.length && !a.grades.includes(grade ?? 0)) continue
    const key = a.topic.toLowerCase()
    const other = best.get(key)
    if (!other || (a.grades.length && !other.grades.length)) best.set(key, a)
  }
  return [...best.values()].sort(
    (a, b) => a.position - b.position || a.topic.localeCompare(b.topic),
  )
}

// What a family asks about, found by the words they use.
export function readEnquiry(
  subject: string,
  body: string,
  answers: Pick<EnquiryAnswer, 'topic' | 'words'>[] = [],
): { topics: string[]; grade?: number; year?: number } {
  const text = plain(subject + ' \n ' + body)
  const topics: string[] = [
    autoTopics.open,
    ...commonTopics.slice(0, 2),
    autoTopics.documents,
    autoTopics.fees,
    ...commonTopics.slice(2),
  ]
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  for (const a of answers) if (!topics.some((t) => same(t, a.topic))) topics.push(a.topic)
  const asked = topics.filter((t) =>
    [...(known[t] ?? [t]), ...answers.filter((a) => same(a.topic, t)).flatMap((a) => a.words)].some(
      (w) => mentions(text, w),
    ),
  )
  const year = /\b(20\d\d)\s*[-–—/]\s*(?:20)?(\d\d)\b/.exec(subject + ' ' + body)
  const starts =
    year && (Number(year[1]) + 1) % 100 === Number(year[2]) ? Number(year[1]) : undefined
  return { topics: asked, grade: onlyClass(subject) ?? onlyClass(body), year: starts }
}

// The words the reply opens with, until staff write their own.
export const yearTitle = (year: number) => year + '–' + String((year + 1) % 100).padStart(2, '0')
export const replyTitle = (grade: number, year: number) =>
  `Admission to ${classTitle(grade)}, ${yearTitle(year)}`
// `open` is null when the reply does not say whether the class is open.
export const replyOpening = (grade: number, year: number, open: boolean | null, several: boolean) =>
  [
    'Thank you for writing to us.',
    open !== null &&
      `Admissions to ${classTitle(grade)} for ${yearTitle(year)} are ${open ? 'open' : 'not open at the moment'}.`,
    several && 'Here is what you asked for.',
  ]
    .filter(Boolean)
    .join(' ')
export const visitInvitation =
  'You are welcome to see the school. Reply with a day and time that suits you, and we will confirm it.'

const quotationTerms = z.strictObject({
  plans: z.array(id).min(1).max(12),
  // Paise, taken off the admission fee.
  concession: z.number().int().min(0).max(100_000_000),
  reason: z
    .string()
    .trim()
    .max(80)
    .regex(/^[^\r\n]*$/),
  validUntil: z.iso.date(),
})
const reply = {
  lead: id,
  grade: gradeNumber,
  year: yearNumber,
  subject: z
    .string()
    .trim()
    .min(3, 'Enter a subject.')
    .max(140)
    .regex(/^[^\r\n]+$/),
  opening: z.string().trim().max(1000),
  // The school's answers as staff send them, in this order.
  answers: z.array(z.strictObject({ topic, text: z.string().trim().min(3).max(1500) })).max(10),
  documents: z.boolean(),
  quotation: quotationTerms.nullable(),
  visit: z.boolean(),
  // A button that opens the admission form for this family.
  apply: z.boolean(),
}
export const replyPreview = z.strictObject({ ...reply, pdf: z.boolean() })
export type ReplyPreviewCommand = z.input<typeof replyPreview>
export type ReplyPreview = { html: string; text: string; total: number | null; pdf?: string }
export const enquiryCommands = [
  z.strictObject({
    action: z.literal('answerEnquiry'),
    id,
    ...reply,
    provider: z.enum(['Gmail', 'Outlook']),
    live: z.boolean(),
    followUp: z.iso.date().nullable(),
  }),
  z.strictObject({
    action: z.literal('enquiryAnswer'),
    id,
    version: z.number().int().nonnegative(),
    topic,
    words: z.array(z.string().trim().min(2).max(40)).max(12),
    body: z.string().trim().min(3).max(1500),
    grades: z.array(gradeNumber).max(classNumbers.length),
    position: z.number().int().min(1).max(99),
  }),
  z.strictObject({ action: z.literal('removeEnquiryAnswer'), id }),
] as const

export const replyDraftQuery = z.strictObject({
  lead: id,
  grade: z.coerce.number().pipe(gradeNumber).optional(),
  year: z.coerce.number().pipe(yearNumber).optional(),
})
export type QuotedPlan = {
  id: string
  name: string
  // The plan with the fee that is paid to join the school.
  admission: boolean
  items: { name: string; amount: number }[]
  instalments: { label: string; due: string; amount: number }[]
  total: number
}
// Everything the reply screen can put into an answer, for one class and year.
export type ReplyDraft = {
  grade: number | null
  year: number
  years: number[]
  open: boolean
  // Whether the reply can carry a link to the admission form, and why not.
  apply: boolean
  noApply: string
  documents: string[]
  plans: QuotedPlan[]
  // What is due on admission. A concession cannot be more than this.
  admission: number
  // The most this person may take off, in paise. Null means no limit.
  limit: number | null
  // Set when fees may be missing because nobody chose the branch.
  branchMissing: boolean
}
// Fee plans that are missing for classes that are open, in CRM settings.
export type AnswersOverview = { year: number; unpriced: number[] }

// The family's personal link in a reply.
export const enquiryLink = z.strictObject({ token: z.string().min(20).max(300) })
export const enquiryStart = z.strictObject({
  token: z.string().min(20).max(300),
  student: z
    .string()
    .trim()
    .min(2, 'Enter the child’s name.')
    .max(80)
    .refine((n) => !/^(child of |name not given)/i.test(n), 'Enter the child’s name.'),
  phone: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, 'Enter a 10 digit mobile number.')
    .optional(),
})
export type EnquiryLink = {
  school: string
  // The form is open already. The page goes on to it.
  form?: string
  guardian: string
  student: string
  grade: number
  year: number
  // Only the end of the number the school has. Empty means that the family has to give one.
  phoneEnd: string
  quotation: string | null
}
