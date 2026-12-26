import {
  autoTopics,
  classTitle,
  visitInvitation,
  yearTitle,
  type QuotedPlan,
} from '@campus/contracts'
import type { ReplyPage } from '../emails'
import { rupees } from '../onboarding/common'

// What was quoted, kept as it was told to the family.
export type Quotation = {
  number: string
  date: string
  validUntil: string
  guardian: string
  // Empty while nobody knows the child's name.
  student: string
  grade: number
  year: number
  plans: QuotedPlan[]
  admission: number
  concession: number
  reason: string
  total: number
  staff: string
}
export type ReplyContent = {
  title: string
  guardian: string
  opening: string
  answers: { topic: string; text: string }[]
  documents: string[]
  quotation: Quotation | null
  visit: boolean
  apply: boolean
  staff: string
}

export const longDate = (day: string) =>
  new Date(day + 'T00:00:00Z').toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
export const minus = (paise: number) => '−' + rupees(paise)
export const concessionLabel = (reason: string) =>
  /concession|discount|scholarship/i.test(reason) ? reason : reason + ' concession'
const together = (names: string[]) => {
  const list = names.map((n, i) =>
    i && /^[A-Z][a-z]/.test(n) ? n[0].toLowerCase() + n.slice(1) : n,
  )
  return list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list.at(-1) : list[0]
}
export const parts = (plan: QuotedPlan) =>
  plan.instalments.length > 1 ? `in ${plan.instalments.length} instalments` : ''

function feeRows(q: Quotation) {
  const rows = [...q.plans]
    .sort((a, b) => Number(b.admission) - Number(a.admission))
    .flatMap((plan) => [
      {
        label: [
          plan.items.length <= 3 ? together(plan.items.map((i) => i.name)) : plan.name,
          parts(plan) || (plan.admission && 'paid once'),
        ]
          .filter(Boolean)
          .join(', '),
        amount: rupees(plan.total),
      },
      ...(plan.admission && q.concession
        ? [{ label: concessionLabel(q.reason), amount: minus(q.concession) }]
        : []),
    ])
  return rows
}

// The email's content. `url` is the family's personal link, when the reply has one.
export function replyPage(c: ReplyContent, url: string | null): ReplyPage {
  const q = c.quotation
  return {
    title: c.title,
    opening: [`Dear ${c.guardian},`, ...c.opening.split(/\n\s*\n/).filter((p) => p.trim())],
    fees: q && {
      heading: 'Fees for ' + classTitle(q.grade),
      rows: feeRows(q),
      total: rupees(q.total),
      note: `Quotation ${q.number} is attached and valid until ${longDate(q.validUntil)}.`,
    },
    sections: [
      ...c.answers.map((a) => ({ heading: a.topic, text: a.text })),
      ...(c.documents.length ? [{ heading: autoTopics.documents, list: c.documents }] : []),
      ...(c.visit ? [{ heading: 'Visit the school', text: visitInvitation }] : []),
    ],
    button: c.apply && url ? { label: 'Start the application', url } : null,
    closing: c.apply
      ? 'You can reply to this email with any question.'
      : 'Reply to this email with any question, or to take the next step.',
    staff: c.staff,
  }
}

// Stands for the family's link wherever staff can read the message.
export const linkMark = '[personal link in the email]'

// The same as words only, for the conversation and for mail apps without pictures.
export function replyText(school: string, page: ReplyPage) {
  const block = (heading: string, lines: string[]) => [heading, ...lines].join('\n')
  return [
    ...page.opening,
    page.fees &&
      block(page.fees.heading, [
        ...page.fees.rows.map((r) => `${r.label}: ${r.amount}`),
        `Total for the first year: ${page.fees.total}`,
        page.fees.note,
      ]),
    ...page.sections.map((s) =>
      block(s.heading, [...(s.text ? [s.text] : []), ...(s.list ?? []).map((x) => '- ' + x)]),
    ),
    page.button && `${page.button.label}: ${page.button.url}`,
    page.closing,
    `${page.staff}\nAdmissions, ${school}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}
export const quotationFile = (q: Quotation) =>
  `Fee quotation ${classTitle(q.grade)} ${yearTitle(q.year).replace('–', '-')}.pdf`
