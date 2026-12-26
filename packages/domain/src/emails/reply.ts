import type { MailPage } from '@campus/integrations'
import {
  button,
  font,
  green,
  header,
  ink,
  line,
  linked,
  page,
  paragraph,
  picture,
  safe,
  soft,
  type EmailBrand,
} from './render'

// The reply to an enquiry: what the family asked, one heading for each topic.
export type ReplyPage = {
  title: string
  // Each paragraph on its own.
  opening: string[]
  fees: {
    heading: string
    rows: { label: string; amount: string }[]
    total: string
    note: string
  } | null
  sections: { heading: string; text?: string; list?: string[] }[]
  // The family's personal link. Without one the email asks for a reply.
  button: { label: string; url: string } | null
  closing: string
  staff: string
}

const heading = (text: string) =>
  `<h2 style="margin:8px 0 10px;${font}font-size:18px;line-height:24px;font-weight:700;color:${ink}">${safe(text)}</h2>`
const items = (tag: 'ol' | 'ul', lines: string[]) =>
  `<${tag} style="margin:0 0 20px;padding:0 0 0 22px;${font}font-size:16px;line-height:25px;color:${ink}">${lines
    .map((x) => `<li style="margin:0 0 6px">${linked(x)}</li>`)
    .join('')}</${tag}>`

// Staff type steps as "1. …" and points as "- …". Everything else is a paragraph.
function written(text: string) {
  const out: string[] = []
  let kind: 'ol' | 'ul' | 'p' | undefined
  let lines: string[] = []
  const flush = () => {
    if (lines.length)
      out.push(kind === 'p' ? paragraph(linked(lines.join('\n'))) : items(kind!, lines))
    lines = []
  }
  for (const raw of text.trim().split('\n')) {
    const value = raw.trim()
    const step = /^\d{1,2}[.)]\s+(.+)$/.exec(value)
    const point = /^[-*•]\s+(.+)$/.exec(value)
    const next = step ? 'ol' : point ? 'ul' : 'p'
    if (!value || next !== kind) flush()
    kind = next
    if (value) lines.push(step?.[1] ?? point?.[1] ?? value)
  }
  flush()
  return out.join('')
}

export function replyEmail(brand: EmailBrand, r: ReplyPage): MailPage {
  const cell = (last: boolean) =>
    `${last ? '' : `border-bottom:1px solid ${line};`}padding:12px 0;${font}font-size:16px;line-height:22px;vertical-align:top;`
  const fees = r.fees
    ? heading(r.fees.heading) +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px">${r.fees.rows
        .map(
          (x) =>
            `<tr><td style="${cell(false)}color:${ink}">${safe(x.label)}</td><td align="right" style="${cell(false)}padding-left:12px;font-weight:600;color:${ink};white-space:nowrap">${safe(x.amount)}</td></tr>`,
        )
        .join(
          '',
        )}<tr><td style="${cell(true)}font-size:17px;font-weight:700;color:${green}">Total for the first year</td><td align="right" style="${cell(true)}padding-left:12px;font-size:17px;font-weight:700;color:${green};white-space:nowrap">${safe(r.fees.total)}</td></tr></table>` +
      `<p style="margin:0 0 22px;${font}font-size:14px;line-height:21px;color:${soft}">${safe(r.fees.note)}</p>`
    : ''
  const body = [
    ...r.opening.map((p) => paragraph(linked(p))),
    fees,
    ...r.sections.map(
      (s) =>
        heading(s.heading) + (s.text ? written(s.text) : '') + (s.list ? items('ul', s.list) : ''),
    ),
    r.button ? button(r.button.label, r.button.url) : '',
    paragraph(safe(r.closing)),
    `<p style="margin:0 0 16px;${font}font-size:16px;line-height:24px;color:${ink}">${safe(r.staff)}<br><span style="font-size:14px;color:${soft}">Admissions, ${safe(brand.school)}</span></p>`,
  ].join('')
  const art = r.fees ? 'fees' : 'school'
  const made = page(
    brand,
    r.title,
    header(r.title, r.fees ? { art, deep: true } : { art }),
    body,
    'You can reply to this email.',
  )
  made.images.push({ name: art, png: picture(art) })
  return made
}
