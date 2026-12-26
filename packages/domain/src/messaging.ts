import {
  defaultRule,
  fillMessage,
  messageCatalogue,
  messageChannels,
  messageKinds,
  messagePreview,
  messagingDefaults,
  placeholdersFor,
  placeholdersIn,
  type Command,
  type MessageChannel,
  type MessageKind,
  type MessagePreview,
  type MessageRule,
  type MessageSettings,
  type Messaging,
  type Provider,
  type SmsProvider,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import {
  Busy,
  Refused,
  sendNotification,
  type Account,
  type CodeRoute,
  type MessageProvider,
  type SmsReport,
} from '@campus/integrations'
import { account, mailProvider } from './accounts'
import { staffOnly } from './accounts'
import { event, invalid, missing, Problem, writable } from './base'
import { conflict } from './conflict'
import { design, designedEmail, emailBrand, messageLooks } from './emails'

type Of<A extends Command['action']> = Extract<Command, { action: A }>
type Route = {
  channels: MessageChannel[]
  smsProvider: SmsProvider
  codeTemplate: string
  smsLimit: number
  smsUsed: number
}

// Readable by the worker and by a parent asking for a code, who cannot see the settings themselves.
export async function messageRoute(tx: Tx): Promise<Route> {
  const [r] = (
    await tx.execute(sql`SELECT channels,sms_provider AS "smsProvider",code_template AS "codeTemplate",
      sms_limit AS "smsLimit",sms_used AS "smsUsed" FROM campus.message_route()`)
  ).rows
  return r as unknown as Route
}
export async function messageSettings(tx: Tx): Promise<MessageSettings> {
  const [s] = (
    await tx.execute(sql`SELECT version,channels,sms_provider AS "smsProvider",code_template AS "codeTemplate",
      sms_limit AS "smsLimit",review_url AS "reviewUrl",opens,closes,
      family_password AS "familyPassword",family_code AS "familyCode" FROM campus.message_settings`)
  ).rows
  return (s as unknown as MessageSettings) ?? messagingDefaults
}
export async function messageRules(tx: Tx): Promise<MessageRule[]> {
  const { rows } =
    await tx.execute(sql`SELECT kind,version,enabled,channels,delay_days AS "delayDays",subject,body,
    sms_template AS "smsTemplate",whatsapp_template AS "whatsappTemplate" FROM campus.message_rules`)
  return messageKinds.map(
    (kind) => (rows.find((r) => r.kind === kind) as unknown as MessageRule) ?? defaultRule(kind),
  )
}
export const messageRule = async (tx: Tx, kind: MessageKind) =>
  (await messageRules(tx)).find((r) => r.kind === kind)!

// The service and account that carry a channel, when they are live.
export function messageSender(
  school: string,
  channel: MessageChannel,
  sms: SmsProvider,
): { provider: MessageProvider; account: Account } | undefined {
  const provider: MessageProvider | undefined =
    channel === 'Email'
      ? mailProvider(school)
      : channel === 'WhatsApp'
        ? 'WhatsApp'
        : sms === 'None'
          ? undefined
          : sms
  const saved = provider && account(school, provider as Provider)
  return provider && saved ? { provider, account: saved } : undefined
}

export type CodeReach = { phone: string; email: string }
// The demo shows codes on the page. A real school needs a live SMS service or email account that
// reaches this person.
export const canSendCode = async (tx: Tx, school: string, to: CodeReach) =>
  !staffOnly() || !!(await codeRoute(tx, school, to))
export const byEmail = (route?: CodeRoute) =>
  route?.provider === 'Gmail' || route?.provider === 'Outlook'
// Codes go by the first of the school's channels that is email or SMS and works for this person. They
// have no rule, sending hours or monthly limit. WhatsApp allows codes only in its own kind of template.
export async function codeRoute(
  tx: Tx,
  school: string,
  to: CodeReach,
): Promise<CodeRoute | undefined> {
  const { channels, smsProvider, codeTemplate } = await messageRoute(tx)
  const { off } = await codeDelivery(tx)
  for (const channel of channels) {
    if (channel === 'WhatsApp' || !(channel === 'Email' ? to.email : to.phone)) continue
    const sender = messageSender(school, channel, smsProvider)
    if (!sender || off.includes(sender.provider)) continue
    const { provider, account } = sender
    if (provider === 'MSG91') {
      if (codeTemplate) return { provider, account, template: codeTemplate }
    } else if (provider !== 'WhatsApp') return { provider, account }
  }
  return undefined
}
// The email of the parent sign-in in context, if it has one, and the connectors the school turned off.
export async function codeDelivery(tx: Tx) {
  const [row] = (await tx.execute(sql`SELECT email,off FROM campus.code_delivery()`)).rows
  return row as { email: string; off: string[] }
}

// The rupee sign and curly quotes would double the price of an SMS.
export const smsText = (body: string) =>
  body.replace(/₹\s*/g, 'Rs ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')

// The values an approved template takes, by placeholder name. Providers refuse empty or multi-line ones.
export const templateValues = (body: string, facts: Record<string, string>) =>
  Object.fromEntries(
    placeholdersIn(body)
      .filter((k) => Object.hasOwn(facts, k))
      .map((k) => [k, facts[k].replace(/\s+/g, ' ').trim() || '-']),
  )

// `login` is the family sign-in a message is about. The message then stays with that person.
export type Target = {
  kind: MessageKind
  lead: string
  phone: string
  email: string
  login?: string
}
type Pick = { channel?: MessageChannel; why: string }
// Goes through the rule's channels in order and stops at the first that can carry this message now.
export async function pickChannel(
  tx: Tx,
  school: string,
  t: Target,
  tried: string[] = [],
  only?: MessageChannel,
): Promise<Pick> {
  const route = await messageRoute(tx)
  const rule = await messageRule(tx, t.kind)
  const [contact] = (
    await tx.execute(sql`SELECT opted,sms_opted,EXISTS(SELECT FROM campus.interactions i WHERE i.lead=c.lead
        AND i.provider='WhatsApp' AND i.status='Received' AND i.destination=${t.phone}
        AND i.created>now()-interval '24 hours') AS talking
      FROM campus.contacts c WHERE lead=${t.lead}`)
  ).rows
  const off = new Set(
    (await tx.execute(sql`SELECT provider FROM campus.preferences WHERE NOT enabled`)).rows.map(
      (r) => String(r.provider),
    ),
  )
  const review = t.kind === 'Review request'
  const blocked = (channel: MessageChannel) => {
    if (channel === 'Email' && !t.email) return 'no email address'
    if (channel !== 'Email' && !t.phone) return 'no mobile number'
    if (channel === 'SMS' && route.smsProvider === 'None') return 'no SMS service chosen'
    const sender = messageSender(school, channel, route.smsProvider)
    if (!sender) return 'not connected'
    if (off.has(sender.provider)) return 'connector turned off'
    if (channel === 'SMS') {
      if (sender.provider === 'MSG91' && !rule.smsTemplate) return 'no approved template'
      if (route.smsUsed >= route.smsLimit) return 'monthly limit reached'
      if (review && !contact?.sms_opted) return 'no SMS consent'
    }
    if (channel === 'WhatsApp') {
      if (review && !contact?.opted) return 'no WhatsApp opt-in'
      if (!rule.whatsappTemplate && !contact?.talking) return 'no approved template'
    }
    return ''
  }
  const order = (rule.channels.length ? rule.channels : route.channels).filter(
    (c) => route.channels.includes(c) && (!only || c === only),
  )
  const notes: string[] = []
  for (const channel of order) {
    if (tried.includes(channel)) continue
    const why = blocked(channel)
    if (!why) return { channel, why: '' }
    notes.push(channel + ': ' + why)
  }
  return {
    why: notes.join('. ') || (tried.length ? 'Every channel was tried' : 'No channel is on'),
  }
}

export type Written = {
  key: string
  onboarding: string | null
  subject: string
  body: string
  facts: Record<string, string>
}
// Records the message on the first channel that can carry it, or for staff to send. Says which.
export async function placeMessage(
  tx: Tx,
  school: string,
  t: Target,
  m: Written,
  tried: string[] = [],
): Promise<MessageChannel | undefined> {
  const { channel, why } = await pickChannel(tx, school, t, tried)
  if (!channel)
    // A newer message for staff to send replaces an older one of the same kind.
    await tx.execute(sql`UPDATE campus.lead_messages SET status='Cancelled',detail='A newer message replaced it.',
      updated=now() WHERE lead_id=${t.lead} AND purpose=${t.kind} AND status='Needs sending' AND key<>${m.key}
      AND login IS NOT DISTINCT FROM ${t.login ?? null}`)
  await tx.execute(sql`INSERT INTO campus.lead_messages(school_id,lead_id,onboarding_id,key,purpose,channel,destination,
      subject,body,facts,status,login,phone,email)
    VALUES(campus.school_ctx(),${t.lead},${m.onboarding},${m.key},${t.kind},${channel ?? 'By hand'},
      ${channel === 'Email' ? t.email : t.phone || t.email || 'No contact details'},${m.subject.slice(0, 160)},
      ${(channel === 'SMS' ? smsText(m.body) : m.body).slice(0, 2000)},${JSON.stringify(m.facts)}::jsonb,
      ${channel ? 'Queued' : 'Needs sending'},${t.login ?? null},${t.login ? t.phone : null},${t.login ? t.email : null})
    ON CONFLICT DO NOTHING`)
  if (!channel)
    await tx.execute(sql`UPDATE campus.lead_messages SET detail=${why.slice(0, 200)}
      WHERE lead_id=${t.lead} AND key=${m.key} AND status='Needs sending'`)
  return channel
}

// After a refusal or a failed delivery, moves the message to the next channel, or to staff.
export async function tryNextChannel(tx: Tx, school: string, id: string) {
  const [m] = (
    await tx.execute(sql`SELECT m.lead_id,m.onboarding_id,m.key,m.purpose,m.subject,m.body,m.facts,
        m.login,coalesce(m.phone,o.phone,e.phone) AS phone,
        coalesce(m.email,nullif(o.email,''),k.email,'') AS email,
        ARRAY(SELECT x.channel FROM campus.lead_messages x WHERE x.lead_id=m.lead_id AND x.key=m.key) AS tried
      FROM campus.lead_messages m JOIN campus.enquiries e ON (e.school_id,e.id)=(m.school_id,m.lead_id)
      LEFT JOIN campus.contacts k ON (k.school_id,k.lead)=(m.school_id,m.lead_id)
      LEFT JOIN campus.onboardings o ON (o.school_id,o.id)=(m.school_id,m.onboarding_id) WHERE m.id=${id}`)
  ).rows
  if (!m) return
  await placeMessage(
    tx,
    school,
    {
      kind: m.purpose as MessageKind,
      lead: String(m.lead_id),
      phone: String(m.phone),
      email: String(m.email),
      login: m.login ? String(m.login) : undefined,
    },
    {
      key: String(m.key),
      onboarding: m.onboarding_id ? String(m.onboarding_id) : null,
      subject: String(m.subject),
      body: String(m.body),
      facts: m.facts as Record<string, string>,
    },
    m.tried as string[],
  )
}

// A provider's delivery report. A failed message moves to the next channel.
export async function reportDelivery(
  tx: Tx,
  school: string,
  channel: MessageChannel,
  report: SmsReport,
) {
  const detail =
    report.status === 'Failed' ? 'Not delivered. ' + (report.reason || 'No reason given') : ''
  const [m] = (
    await tx.execute(sql`UPDATE campus.lead_messages SET status=${report.status},detail=${detail.slice(0, 200)},
      updated=now() WHERE external_id=${report.id} AND channel=${channel} AND status='Sent' RETURNING id`)
  ).rows
  if (m) {
    if (report.status === 'Failed') await tryNextChannel(tx, school, String(m.id))
    return true
  }
  const [r] = (
    await tx.execute(
      sql`SELECT campus.report_notification(${report.id},${channel},${report.status},${detail}) AS ok`,
    )
  ).rows
  return !!r.ok
}

export async function saveMessaging(tx: Tx, c: Of<'messaging'>) {
  if (c.closes <= c.opens) throw invalid('The last sending hour must be after the first.')
  if (!c.reviewUrl && (await messageRule(tx, 'Review request')).enabled)
    throw invalid('Turn off the review request before removing the review link.')
  if (!c.channels.includes('Email') && (await messageRule(tx, 'Enquiry')).enabled)
    throw invalid('Turn off the thank-you email before removing Email.')
  if (!c.familyPassword && !c.familyCode)
    throw invalid('Keep at least one way for families to sign in.')
  const channels = sql`${sql.param(c.channels)}::text[]`
  const done =
    c.version === 0
      ? await tx.execute(sql`INSERT INTO campus.message_settings(school_id,channels,sms_provider,code_template,sms_limit,
          review_url,opens,closes,family_password,family_code,actor) VALUES(campus.school_ctx(),${channels},${c.smsProvider},${c.codeTemplate},
          ${c.smsLimit},${c.reviewUrl},${c.opens},${c.closes},${c.familyPassword},${c.familyCode},
          campus.user_ctx()) ON CONFLICT DO NOTHING`)
      : await tx.execute(sql`UPDATE campus.message_settings SET channels=${channels},sms_provider=${c.smsProvider},
          code_template=${c.codeTemplate},sms_limit=${c.smsLimit},review_url=${c.reviewUrl},opens=${c.opens},
          closes=${c.closes},family_password=${c.familyPassword},family_code=${c.familyCode},version=version+1,actor=campus.user_ctx() WHERE version=${c.version}`)
  if (!done.rowCount) throw conflict()
  return { ok: true }
}

function checkWording(kind: MessageKind, c: { subject: string; body: string }) {
  const allowed = placeholdersFor(kind)
  const unknown = placeholdersIn(c.subject + c.body).filter((p) => !allowed.includes(p))
  if (unknown.length) throw invalid(`This message has no {${unknown[0]}} to fill in.`)
  for (const p of messageCatalogue[kind].needs)
    if (!placeholdersIn(c.body).includes(p)) throw invalid(`Keep {${p}} in the message.`)
}
export async function saveMessageRule(tx: Tx, c: Of<'messageRule'>) {
  checkWording(c.kind, c)
  if (c.kind === 'Review request' && c.enabled && !(await messageSettings(tx)).reviewUrl)
    throw invalid('Add the review link under Channels and SMS first.')
  if (c.kind === 'Enquiry' && c.enabled && !(await messageSettings(tx)).channels.includes('Email'))
    throw invalid('Add Email under Channels and SMS first.')
  const channels = sql`${sql.param(c.channels)}::text[]`
  const done =
    c.version === 0
      ? await tx.execute(sql`INSERT INTO campus.message_rules(school_id,kind,enabled,channels,delay_days,subject,body,
          sms_template,whatsapp_template,actor) VALUES(campus.school_ctx(),${c.kind},${c.enabled},${channels},
          ${c.delayDays},${c.subject},${c.body},${c.smsTemplate},${c.whatsappTemplate},campus.user_ctx())
          ON CONFLICT DO NOTHING`)
      : await tx.execute(sql`UPDATE campus.message_rules SET enabled=${c.enabled},channels=${channels},
          delay_days=${c.delayDays},subject=${c.subject},body=${c.body},sms_template=${c.smsTemplate},
          whatsapp_template=${c.whatsappTemplate},version=version+1,actor=campus.user_ctx()
          WHERE kind=${c.kind} AND version=${c.version}`)
  if (!done.rowCount) throw conflict()
  return { ok: true }
}

const sample: Record<string, string> = {
  guardian: 'Test Parent',
  student: 'Test Student',
  first_name: 'Test',
  class: '5',
  link: 'https://example.org/test',
  password_link: 'https://example.org/test',
  details_link: 'https://example.org/test',
  students: 'Test Student',
  until: '31 March 2027',
  reference: 'ADM-2027-000000',
  items: 'Birth certificate',
  amount: 'Rs 100',
  due: '31 March 2027',
  student_id: 'SCH-2027-000000',
  admission_number: 'TC-0000',
  receipt: 'Receipt TEST.',
  username: '98765XXXXX',
  sign_in: 'Parents sign in with their mobile number.',
  reason: 'This is a test.',
  apply_online: 'You can also fill in the application form at https://example.org/test .',
  apply_link: 'https://example.org/test',
}
async function sampleFacts(tx: Tx): Promise<Record<string, string>> {
  const [s] = (await tx.execute(sql`SELECT name FROM campus.schools`)).rows
  return {
    ...sample,
    school: String(s.name),
    review_link: (await messageSettings(tx)).reviewUrl || sample.link,
  }
}
const sampleEmail = (
  tx: Tx,
  kind: MessageKind,
  message: { subject: string; body: string },
  facts: Record<string, string>,
) => design(async () => designedEmail(await emailBrand(tx), messageLooks[kind], message, facts))

// A message as a family would get it, with made-up details. Nothing is saved or sent.
export async function previewMessage(tx: Tx, input: unknown): Promise<MessagePreview> {
  await writable(tx, true)
  const c = messagePreview.parse(input)
  const facts = await sampleFacts(tx)
  const subject = fillMessage(c.subject, facts)
  const text = fillMessage(c.body, facts)
  const sms = smsText(text)
  const [{ parts }] = (await tx.execute(sql`SELECT campus.sms_parts(${sms}) AS parts`)).rows
  const page = await sampleEmail(tx, c.kind, { subject, body: text }, facts)
  // In the email its pictures are attachments. A page on screen needs them inside it.
  const html = page?.images.reduce(
    (all, { name, png }) =>
      all.replaceAll(`"cid:${name}"`, `"data:image/png;base64,${png.toString('base64')}"`),
    page.html,
  )
  return { subject, text, sms, parts: Number(parts), html }
}
export async function testMessage(tx: Tx, school: string, c: Of<'testMessage'>) {
  const { only } = messageCatalogue[c.kind]
  if (only && c.channel !== only) throw invalid(`This message goes only by ${only}.`)
  const route = await messageRoute(tx)
  const to =
    c.channel === 'Email' ? c.to : c.to.replace(/[\s()-]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, '')
  if (c.channel === 'Email' ? !/^\S+@\S+\.\S+$/.test(to) : !/^[6-9]\d{9}$/.test(to))
    throw invalid(
      c.channel === 'Email' ? 'Enter an email address.' : 'Enter a 10 digit mobile number.',
    )
  if (c.channel === 'SMS' && route.smsProvider === 'None')
    throw new Problem(409, 'Choose an SMS service first.')
  const sender = messageSender(school, c.channel, route.smsProvider)
  if (!sender)
    throw new Problem(409, c.channel + ' is not connected. Add the account under Connectors first.')
  if (c.draft) checkWording(c.kind, c.draft)
  const rule = c.draft ?? (await messageRule(tx, c.kind))
  const template =
    c.channel === 'SMS' ? rule.smsTemplate : c.channel === 'WhatsApp' ? rule.whatsappTemplate : ''
  if (!template && (c.channel === 'WhatsApp' || sender.provider === 'MSG91'))
    throw new Problem(409, `Add the approved ${sender.provider} template to this message first.`)
  const facts = await sampleFacts(tx)
  const subject = fillMessage(rule.subject, facts)
  const body = fillMessage(rule.body, facts)
  const page =
    c.channel === 'Email' ? await sampleEmail(tx, c.kind, { subject, body }, facts) : undefined
  try {
    const id = await sendNotification(
      {
        id: 'test',
        channel: c.channel,
        destination: to,
        subject,
        body: c.channel === 'SMS' ? smsText(body) : body,
        page,
        template,
        values: templateValues(rule.body, facts),
      },
      sender.provider,
      sender.account,
    )
    if (!id) throw Error('No message ID')
  } catch (err) {
    if (err instanceof Refused)
      throw new Problem(502, `${sender.provider} refused the sample: ${err.message}`)
    if (err instanceof Busy)
      throw new Problem(503, sender.provider + ' is busy. Try again in a minute.')
    throw new Problem(
      502,
      `${sender.provider} did not confirm the sample. Check whether it arrived.`,
    )
  }
  return { ok: true }
}

// Staff sent the message from their own phone or mailbox.
export async function markMessageSent(tx: Tx, c: Of<'messageSent'>) {
  const [m] = (
    await tx.execute(sql`UPDATE campus.lead_messages SET status='Sent by hand',sent_by=campus.user_ctx(),updated=now()
      WHERE id=${c.id} AND status='Needs sending' RETURNING lead_id,onboarding_id,purpose`)
  ).rows
  if (!m) throw missing()
  if (m.onboarding_id && m.purpose === 'Invitation')
    await tx.execute(
      sql`UPDATE campus.onboardings SET link_shared=now() WHERE id=${String(m.onboarding_id)}`,
    )
  await event(
    tx,
    String(m.lead_id),
    messageCatalogue[m.purpose as MessageKind].name + ' sent by hand',
  )
  return { ok: true }
}

// Waiting messages that still make sense: a form link is no use once the family has sent the form.
export const stillNeeded = sql`m.status='Needs sending' AND (m.onboarding_id IS NULL OR CASE
  WHEN m.purpose IN ('Invitation','Reminder','Corrections') THEN o.state IN ('Invited','Collecting','Corrections')
  WHEN m.purpose IN ('Payment','Payment failed') THEN o.state='AwaitingPayment' ELSE true END)`

export async function messagingOverview(tx: Tx): Promise<Messaging> {
  const { smsUsed } = await messageRoute(tx)
  const [w] = (
    await tx.execute(sql`SELECT count(*)::int AS n FROM campus.lead_messages m
      LEFT JOIN campus.onboardings o ON (o.school_id,o.id)=(m.school_id,m.onboarding_id) WHERE ${stillNeeded}`)
  ).rows
  return {
    settings: await messageSettings(tx),
    rules: await messageRules(tx),
    smsUsed,
    waiting: Number(w.n),
  }
}
export const noMessaging: Messaging = {
  settings: messagingDefaults,
  rules: [],
  smsUsed: 0,
  waiting: 0,
}
export const channelsReady = async (tx: Tx, school: string) => {
  const { smsProvider, channels } = await messageRoute(tx)
  return messageChannels.filter(
    (c) => channels.includes(c) && !!messageSender(school, c, smsProvider),
  )
}
