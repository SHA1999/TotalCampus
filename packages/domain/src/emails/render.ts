import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { MailPage } from '@campus/integrations'
import type { Art, Look } from './looks'

// Turns a finished message into a designed email. It only writes HTML: choosing the channel and sending
// stay with the callers. Mail apps ignore most modern CSS, so this uses tables and inline styles.
export type EmailBrand = {
  school: string
  address: string
  phone: string
  email: string
  website: string
  logo?: Buffer
  // The parent portal's address, when the server has a public one.
  portal?: string
}
type Message = { subject: string; body: string }

export const green = '#0F6B4D'
export const tint = '#E2F5EB'
export const ink = '#0F1B33'
export const soft = '#55607A'
export const line = '#E4E9F0'
const ground = '#F3F5FA'
export const font = "font-family:Figtree,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"

export const safe = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
const webLink = (text = '') => /^https?:\/\/\S+$/.test(text) && URL.canParse(text)

const pictures = new Map<Art, Buffer>()
export function picture(art: Art) {
  let png = pictures.get(art)
  if (!png) {
    // Both src/emails and dist/emails sit two folders below the package.
    png = readFileSync(join(__dirname, '..', '..', 'email-art', art + '.png'))
    pictures.set(art, png)
  }
  return png
}

// Text with its web addresses made clickable. Punctuation after an address is not part of it.
export const linked = (text: string) =>
  text
    .split(/(https?:\/\/[^\s<>"]+)/)
    .map((part, i) => {
      if (i % 2 === 0) return safe(part).replace(/\n/g, '<br>')
      const url = part.replace(/[.,;:!?)\]]+$/, '')
      return webLink(url)
        ? `<a href="${safe(url)}" style="color:${green};overflow-wrap:anywhere;word-break:break-word">${safe(url)}</a>${safe(part.slice(url.length))}`
        : safe(part)
    })
    .join('')
export const paragraph = (html: string) =>
  `<p style="margin:0 0 16px;${font}font-size:16px;line-height:25px;color:${ink}">${html}</p>`

// One long paragraph is hard to read in an email, so the greeting stands alone and sentences go in pairs.
// A full stop after a short word may be a name, such as "S. Kumar" or "St. Mary", and never splits.
function paragraphs(body: string) {
  const text = body.trim()
  if (text.includes('\n')) return text.split(/\n\s*\n/)
  const greeting = /^Dear [^,]{1,120},(?=\s)/.exec(text)?.[0] ?? ''
  const rest = text.slice(greeting.length).trim()
  const sentences = rest
    .split(/(?<=[\p{L}\p{N})]{4}[.!?])\s+(?=[\p{Lu}\p{N}])/u)
    .reduce<string[]>((all, s) => {
      const last = all.at(-1)
      if (last && /\b(?:Shri|Prof|Capt|Class)\.$/.test(last)) all[all.length - 1] = last + ' ' + s
      else all.push(s)
      return all
    }, [])
  const pairs: string[] = []
  for (let i = 0; i < sentences.length; i += 2) pairs.push(sentences.slice(i, i + 2).join(' '))
  const first = pairs[0] ?? ''
  if (greeting && first) pairs[0] = first.charAt(0).toUpperCase() + first.slice(1)
  return [greeting, ...pairs].filter(Boolean)
}

const write = (body: string) =>
  paragraphs(body)
    .map((p) => paragraph(linked(p)))
    .join('')

// The button carries the link, so the sentence points at the button instead of showing a long address.
function pointAtButton(body: string, url: string) {
  const at = body.indexOf(url)
  let before = body.slice(0, at).trimEnd()
  const after = body.slice(at + url.length).trimStart()
  if (/\s(at|on|via)$/i.test(before)) before = before.replace(/\S+$/, 'with the button below')
  else if (before.endsWith(':')) before = before.slice(0, -1) + (/^[.!?]/.test(after) ? '' : '.')
  else before += ' the button below'
  return (before + (/^[.,;:!?)]/.test(after) ? '' : ' ') + after).trim()
}

const row = (label: string, value: string, last: boolean) => {
  const edge = last ? '' : `border-bottom:1px solid ${line};`
  return `<tr><td style="${edge}padding:12px 12px 12px 0;${font}font-size:14px;line-height:20px;color:${soft};vertical-align:top" width="38%">${safe(label)}</td><td style="${edge}padding:12px 0;${font}font-size:15px;line-height:20px;font-weight:600;color:${ink};vertical-align:top;word-break:break-word">${safe(value)}</td></tr>`
}
export const button = (label: string, url: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px"><tr><td bgcolor="${green}" style="border-radius:999px"><a href="${safe(url)}" style="display:inline-block;padding:14px 28px;${font}font-size:16px;line-height:20px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:999px">${safe(label)}</a></td></tr></table>`

export function header(title: string, look: Pick<Look, 'art' | 'deep'>) {
  const deep = look.deep
  const back = deep ? green : tint
  // A school year stays on one line.
  const heading = `<h1 class="title" style="margin:0;${font}font-size:28px;line-height:34px;font-weight:700;letter-spacing:-0.4px;color:${deep ? '#FFFFFF' : ink}">${safe(title).replace(/\d{4}–\d{2}/, '<span style="white-space:nowrap">$&</span>')}</h1>`
  // The school scene runs across the whole header. The smaller pictures stand beside the title.
  if (look.art === 'school')
    return `<tr><td bgcolor="${back}" class="pad" style="padding:36px 40px 8px">${heading}</td></tr><tr><td bgcolor="${back}" style="font-size:0;line-height:0"><img src="cid:school" width="600" alt="" style="display:block;width:100%;height:auto;border:0"></td></tr>`
  const art = look.art
    ? `<td width="112" align="right" style="vertical-align:middle"><img src="cid:${look.art}" width="96" height="96" alt="" style="display:block;border:0"></td>`
    : ''
  return `<tr><td bgcolor="${back}" class="pad" style="padding:28px 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="vertical-align:middle">${heading}</td>${art}</tr></table></td></tr>`
}

export function page(
  b: EmailBrand,
  title: string,
  top: string,
  body: string,
  why: string,
): MailPage {
  const images: MailPage['images'] = b.logo ? [{ name: 'logo', png: b.logo }] : []
  const mark = b.logo
    ? `<img src="cid:logo" height="44" alt="" style="display:block;height:44px;width:auto;max-width:160px;border:0">`
    : `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="44" height="44" align="center" bgcolor="${green}" style="border-radius:12px;${font}font-size:20px;font-weight:700;color:#FFFFFF">${safe([...b.school][0] ?? '')}</td></tr></table>`
  const site = b.website && (/^https?:/.test(b.website) ? b.website : 'https://' + b.website)
  const quiet = `color:${soft};text-decoration:underline`
  const reach = [
    b.phone && safe(b.phone),
    b.email && `<a href="mailto:${safe(b.email)}" style="${quiet}">${safe(b.email)}</a>`,
    webLink(site) &&
      `<a href="${safe(site)}" style="${quiet}">${safe(b.website.replace(/^https?:\/\//, ''))}</a>`,
  ].filter(Boolean)
  const foot = [
    `<b style="color:${ink}">${safe(b.school)}</b>`,
    safe(b.address).replace(/\n/g, '<br>'),
    reach.join('&nbsp;&nbsp; '),
  ].filter(Boolean)
  return {
    sender: b.school,
    images,
    html: `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${safe(title)}</title><style>@media (max-width:480px){.pad{padding-left:22px!important;padding-right:22px!important}.title{font-size:23px!important;line-height:29px!important}}</style></head>
<body style="margin:0;padding:0;background:${ground}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${ground}"><tr><td align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;text-align:left">
<tr><td style="padding:0 4px 18px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="vertical-align:middle">${mark}</td><td style="vertical-align:middle;padding-left:12px;${font}font-size:18px;line-height:24px;font-weight:700;color:${ink}">${safe(b.school)}</td></tr></table></td></tr>
<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="border-radius:20px;overflow:hidden">${top}<tr><td class="pad" style="padding:32px 40px 20px">${body}</td></tr></table></td></tr>
<tr><td style="padding:22px 4px 8px;${font}font-size:13px;line-height:21px;color:${soft}">${foot.join('<br>')}<p style="margin:12px 0 0">${safe(why)}</p></td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`,
  }
}

// An automatic message: the school's own wording, with a picture, the facts and a button around it.
export function designedEmail(
  brand: EmailBrand,
  look: Look,
  message: Message,
  given: Record<string, unknown>,
): MailPage {
  const facts = Object.fromEntries(
    Object.entries(given)
      .filter(([, v]) => typeof v === 'string' || typeof v === 'number')
      .map(([k, v]) => [k, String(v).trim()]),
  )
  let text = message.body
  for (const sentence of look.repeats?.(facts) ?? []) text = text.replace(sentence, () => '')
  const url = look.link === 'portal' ? brand.portal : look.link && facts[look.link]
  const inText = !!url && look.link !== 'portal'
  // A link that has expired is replaced by words, so there is nothing to open.
  const open = webLink(url) && (!inText || text.includes(url!)) ? url! : ''
  if (open && inText) text = pointAtButton(text, open)

  const at = facts.items ? text.indexOf(facts.items) : -1
  const words =
    at < 0
      ? write(text)
      : [
          write(text.slice(0, at)),
          `<ul style="margin:0 0 16px;padding:0 0 0 20px;${font}font-size:16px;line-height:25px;color:${ink}">${facts.items
            .split('; ')
            .map((x) => `<li style="margin:0 0 6px">${safe(x)}</li>`)
            .join('')}</ul>`,
          write(text.slice(at + facts.items.length).replace(/^[.\s]+/, '')),
        ].join('')
  const amount =
    look.amount && facts[look.amount[1]]
      ? `<p style="margin:0 0 2px;${font}font-size:14px;line-height:20px;color:${soft}">${safe(look.amount[0])}</p><p style="margin:0 0 20px;${font}font-size:38px;line-height:44px;font-weight:700;letter-spacing:-0.8px;color:${green}">${safe(facts[look.amount[1]])}</p>`
      : ''
  const rows = look.rows.filter(([, key]) => facts[key])
  const table = rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;border-top:1px solid ${line}">${rows
        .map(([label, key], i) => {
          const value = facts[key]
          return row(label, value[0].toUpperCase() + value.slice(1), i === rows.length - 1)
        })
        .join('')}</table>`
    : ''
  const act = open && look.button ? button(look.button(facts), open) : ''
  const made = page(
    brand,
    message.subject,
    header(message.subject, look),
    amount + words + act + table,
    look.why,
  )
  if (look.art) made.images.push({ name: look.art, png: picture(look.art) })
  return made
}

// A message someone at the school wrote: their words on the school's letterhead, and nothing else.
export function letterEmail(brand: EmailBrand, message: Message): MailPage {
  return page(
    brand,
    message.subject,
    '',
    message.body
      .trim()
      .split(/\n\s*\n/)
      .map((p) => paragraph(linked(p)))
      .join(''),
    'You can reply to this email.',
  )
}

// A one-time code. It never carries a link, so families learn not to follow one.
export function codeEmail(brand: EmailBrand, message: Message, code: string): MailPage {
  return page(
    brand,
    message.subject,
    header(message.subject, {}),
    write(message.body) +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px"><tr><td align="center" bgcolor="${ground}" style="border-radius:14px;padding:22px 12px;${font}font-size:36px;line-height:42px;font-weight:700;letter-spacing:8px;color:${ink}">${safe(code)}</td></tr></table>`,
    'Nobody from the school will ask you for this code.',
  )
}
