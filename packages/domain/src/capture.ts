import { randomBytes, randomUUID } from 'node:crypto'
import { sql, type Tx } from '@campus/database'
import {
  gradeNumber,
  capturedLead,
  sources,
  type CapturedLead,
  type CaptureForm,
  type Command,
  type Source,
} from '@campus/contracts'
import { facebookLead, type Account } from '@campus/integrations'
import { invalid, missing, Problem } from './base'
import { checkPublicBranch, publicBranches } from './branches'
import { conflict } from './conflict'

const captureErrors: Record<string, Problem> = {
  P0001: new Problem(409, 'Enquiries are closed for this class.'),
  '42501': new Problem(403, 'Invalid key'),
}
async function step<T>(op: () => Promise<T>) {
  try {
    return await op()
  } catch (err) {
    const code = (err as { cause?: { code?: string }; code?: string }).cause?.code
    if (code && captureErrors[code]) throw captureErrors[code]
    throw err
  }
}

type Via = 'Form' | 'Webhook' | 'Hook'
// Saves a lead from outside the CRM. A child who already has an open lead is not added again.
export async function captureLead(
  tx: Tx,
  school: string,
  input: CapturedLead,
  via: Via,
  key?: string,
) {
  const f = capturedLead.parse(input)
  const [row] = await step(
    async () =>
      (
        await tx.execute(
          sql`SELECT * FROM campus.capture_lead(${school},${f.id},${JSON.stringify(f)}::jsonb,${via},${key ?? null})`,
        )
      ).rows,
  )
  return { id: String(row.id), created: !!row.created }
}

export async function checkCaptureKey(tx: Tx, school: string, key: string) {
  const [row] = (await tx.execute(sql`SELECT campus.capture_key_valid(${school},${key}) AS ok`))
    .rows
  if (!row?.ok) throw captureErrors['42501']
  return { ok: true, test: true }
}

export async function captureForm(tx: Tx, school: string): Promise<CaptureForm> {
  const [form] = (await tx.execute(sql`SELECT * FROM campus.capture_form(${school})`)).rows
  if (!form) throw missing()
  // The thank-you page offers the full application only while the school takes applications.
  const [admissions] = (await tx.execute(sql`SELECT open FROM campus.admission_form(${school})`))
    .rows
  return {
    ...form,
    applications: !!admissions?.open,
    branches: await publicBranches(tx, school),
  } as unknown as CaptureForm
}

const fieldHints: Record<string, string> = {
  phone: 'Enter a 10 digit mobile number that starts with 6, 7, 8 or 9.',
  email: 'Enter a valid email address.',
  student: 'Enter the child’s name.',
  guardian: 'Enter the name of the parent or guardian.',
  grade: 'Choose a class.',
  note: 'Keep your question under 500 characters.',
}
// The public form only says the enquiry arrived, never whether the family was already known.
export async function submitEnquiry(tx: Tx, school: string, input: unknown) {
  if (!input || typeof input !== 'object') throw invalid('Complete the form.')
  const body = input as Record<string, unknown>
  const parsed = capturedLead.safeParse({ ...body, source: 'Website' })
  if (!parsed.success) {
    // Only messages written for families end in a full stop.
    const issue = parsed.error.issues.find((i) => /^[A-Z].*\.$/.test(i.message))
    const field = String(parsed.error.issues[0]?.path[0])
    throw invalid(issue?.message ?? fieldHints[field] ?? 'Check your details and try again.')
  }
  if (!parsed.data.grade) throw invalid('Choose a class.')
  await checkPublicBranch(tx, school, parsed.data.branch)
  await captureLead(tx, school, parsed.data, 'Form')
  return { received: true }
}

export async function saveCapture(tx: Tx, c: Extract<Command, { action: 'capture' }>) {
  const grades = sql`${sql.param([...new Set(c.grades)].sort((a, b) => a - b))}::int[]`
  const done =
    c.version === 0
      ? await tx.execute(sql`INSERT INTO campus.crm_settings(school_id,capture_open,capture_grades,capture_intro)
        VALUES(campus.school_ctx(),${c.open},${grades},${c.intro}) ON CONFLICT DO NOTHING`)
      : await tx.execute(sql`UPDATE campus.crm_settings SET capture_open=${c.open},capture_grades=${grades},
        capture_intro=${c.intro},version=version+1 WHERE version=${c.version}`)
  if (!done.rowCount) throw conflict()
  return { ok: true }
}

// The key is shown once. Only its hash is kept.
export async function newCaptureKey(tx: Tx) {
  const key = randomBytes(20).toString('hex')
  await tx.execute(sql`SELECT campus.set_capture_key(${key})`)
  return { key }
}

// Indian mobile numbers arrive as +91 98765 43210, 098765 43210 or 9876543210.
export function mobileNumber(raw: string) {
  const digits = String(raw ?? '').replace(/\D/g, '')
  const local =
    digits.length === 12 && digits.startsWith('91')
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith('0')
        ? digits.slice(1)
        : digits
  return /^[6-9]\d{9}$/.test(local) ? local : ''
}
const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']
// Names schools use for the years before Class 1. "KG" alone could mean LKG or UKG, so it is left
// for a counsellor to settle.
const preschoolNames: [RegExp, number][] = [
  [/^(playgroup|playschool|playclass|play|pg|prenursery|toddlers?)$/, -4],
  [/^(nursery|nur|nry|prekg|prekindergarten|prek)$/, -3],
  [/^(lkg|lowerkg|lowerkindergarten|juniorkg|jrkg|kg1|kgi|pp1|ppi|preprimary1)$/, -2],
  [/^(ukg|upperkg|upperkindergarten|seniorkg|srkg|kg2|kgii|pp2|ppii|preprimary2)$/, -1],
]
export function preschoolFrom(raw: string) {
  const plain = raw.toLowerCase().replace(/\b(class|std|standard|grade)\b/g, '')
  const words = plain.replace(/[^a-z0-9]/g, '')
  const early = preschoolNames.find(([names]) => names.test(words))
  return early?.[1] ?? 0
}
export function classFrom(raw: string) {
  const early = preschoolFrom(raw)
  if (early) return early
  // Anything else that mentions a preschool class is unclear, such as "KG" or "Nursery 2".
  if (/kg|kinder|nursery|play\s*(group|school)|pre[\s-]*(primary|school)/i.test(raw)) return 0
  const m = /(?:^|\D)(1[0-2]|[1-9])(?:st|nd|rd|th)?(?:\D|$)/i.exec(raw)
  if (m) return Number(m[1])
  // Many schools write Class VI or Std. X.
  const roman = /(?:^|[^a-z])([ivx]+)(?:[^a-z]|$)/i.exec(raw)
  return roman ? romans.indexOf(roman[1].toUpperCase()) + 1 : 0
}
const clip = (s: string, n: number) => s.trim().replace(/\s+/g, ' ').slice(0, n)

// Turns the questions of an ad lead form into a lead. Unknown questions go into the note.
export function leadFromAnswers(
  answers: Record<string, string>,
  extra: { source: Source; campaign?: string; utmSource?: string; utmMedium?: string },
): CapturedLead {
  const get = (...names: string[]) => {
    for (const [k, v] of Object.entries(answers))
      if (v && names.includes(k.toLowerCase().replace(/[\s-]+/g, '_'))) return String(v)
    return ''
  }
  const used = new Set<string>()
  const pick = (...names: string[]) => {
    for (const k of Object.keys(answers))
      if (answers[k] && names.includes(k.toLowerCase().replace(/[\s-]+/g, '_'))) used.add(k)
    return get(...names)
  }
  const guardian =
    pick('full_name', 'name', 'parent_name', 'guardian_name', 'guardian') ||
    [pick('first_name'), pick('last_name')].filter(Boolean).join(' ')
  const student = pick('student_name', 'child_name', 'student', 'child', 'childs_name')
  const phone = mobileNumber(pick('phone_number', 'phone', 'mobile', 'mobile_number', 'whatsapp'))
  const email = pick('email', 'email_address', 'work_email').trim().toLowerCase()
  let grade = 0
  for (const [k, v] of Object.entries(answers))
    if (/class|grade|standard/i.test(k) && v) {
      grade = classFrom(String(v))
      // An answer that names no class stays in the note for the counsellor.
      if (!grade) continue
      used.add(k)
      break
    }
  const rest = Object.entries(answers)
    .filter(([k, v]) => v && !used.has(k))
    .map(([k, v]) => k.replace(/_/g, ' ') + ': ' + v)
  const parent = clip(guardian || 'Parent', 80)
  return {
    id: randomUUID(),
    guardian: parent.length >= 2 ? parent : 'Parent',
    student: clip(student, 80).length >= 2 ? clip(student, 80) : clip('Child of ' + parent, 80),
    phone,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email.slice(0, 200) : '',
    grade: grade || null,
    source: extra.source,
    note: clip(rest.join(' · '), 500),
    campaign: clip(extra.campaign ?? '', 80),
    utmSource: clip(extra.utmSource ?? '', 100),
    utmMedium: clip(extra.utmMedium ?? '', 100),
  }
}

// A lead from a website, a landing page or an automation tool such as Zapier.
export function webhookLead(body: unknown): CapturedLead {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid('Send a JSON object.')
  const answers: Record<string, string> = {}
  for (const [k, v] of Object.entries(body as Record<string, unknown>))
    if (typeof v === 'string' || typeof v === 'number') answers[k] = String(v).slice(0, 500)
  const meta = (k: string) => {
    const v = answers[k] ?? ''
    delete answers[k]
    return v
  }
  const source = meta('source')
  const lead = leadFromAnswers(answers, {
    source: (sources as readonly string[]).includes(source) ? (source as Source) : 'Website',
    campaign: meta('campaign') || meta('utm_campaign'),
    utmSource: meta('utmSource') || meta('utm_source'),
    utmMedium: meta('utmMedium') || meta('utm_medium'),
  })
  const grade = Number(answers.grade)
  if (gradeNumber.safeParse(grade).success) lead.grade = grade
  return lead
}

// Google Ads lead form extensions post this shape, with the key the school entered in Google Ads.
type GoogleLead = {
  google_key?: string
  is_test?: boolean
  campaign_id?: number | string
  user_column_data?: { column_id?: string; column_name?: string; string_value?: string }[]
}
export function googleLead(body: GoogleLead) {
  const answers: Record<string, string> = {}
  for (const col of body.user_column_data ?? []) {
    const name = String(col.column_id || col.column_name || '')
    if (name && col.string_value)
      answers[name === 'FULL_NAME' ? 'full_name' : name] = col.string_value
  }
  return {
    key: String(body.google_key ?? ''),
    test: !!body.is_test,
    lead: leadFromAnswers(answers, {
      source: 'Google ads',
      campaign: body.campaign_id ? 'Google campaign ' + body.campaign_id : '',
      utmSource: 'google',
      utmMedium: 'lead form',
    }),
  }
}

// Facebook sends only the lead id. The answers are read from the Graph API with the school's Meta token.
export async function facebookLeads(tx: Tx, school: string, c: Account, body: unknown) {
  let saved = 0
  const b = body as { object?: string; entry?: { changes?: { field?: string; value?: any }[] }[] }
  if (b?.object !== 'page') return { saved }
  for (const entry of b.entry ?? [])
    for (const change of entry.changes ?? []) {
      if (change.field !== 'leadgen' || !change.value?.leadgen_id) continue
      const found = await facebookLead(c, String(change.value.leadgen_id))
      const answers: Record<string, string> = {}
      for (const f of found.field_data ?? []) answers[f.name] = (f.values ?? []).join(', ')
      const lead = leadFromAnswers(answers, {
        source: 'Facebook ads',
        campaign: found.campaign_name ?? '',
        utmSource: 'facebook',
        utmMedium: 'lead ad',
      })
      if (!lead.phone && !lead.email) continue
      await captureLead(tx, school, lead, 'Hook')
      saved++
    }
  return { saved }
}

// A call or WhatsApp message from a number the CRM has never seen becomes a new lead.
export async function unknownNumber(
  tx: Tx,
  school: string,
  phone: string,
  via: 'Phone' | 'WhatsApp',
) {
  const mobile = mobileNumber(phone)
  if (!mobile) return null
  const lead = await captureLead(
    tx,
    school,
    {
      id: randomUUID(),
      guardian: via === 'Phone' ? 'New caller' : 'WhatsApp contact',
      student: 'Name not given',
      phone: mobile,
      grade: null,
      source: via,
      note: 'First contact by ' + (via === 'Phone' ? 'phone call' : 'WhatsApp') + '.',
    },
    'Hook',
  )
  return lead.id
}
