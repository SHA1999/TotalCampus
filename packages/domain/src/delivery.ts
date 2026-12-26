import { scoped, sql, type DB, type Tx } from '@campus/database'
import { type Interaction, type Provider, id as validId } from '@campus/contracts'
import { account } from './accounts'
import { deliver, recording, type Account } from '@campus/integrations'
import { markResponse } from './communicate'
import { missing, event } from './base'
import { designAs, letterEmail } from './emails'
import { replyMail } from './enquiryReplies'
import { formatOf, saveFile } from './media'
import { reportDelivery } from './messaging'
import { unknownNumber } from './capture'

export async function dispatch(db: DB, school: string, api?: DB) {
  const actor = { school, user: 'worker' }
  const item = (await scoped(
    db,
    actor,
    async (tx) => (await tx.execute(sql`SELECT * FROM campus.claim_delivery()`)).rows[0],
  )) as Interaction | undefined
  if (!item) return
  let receipt: string | null = null
  try {
    const cfg = account(school, item.provider as Provider)
    if (cfg) {
      // The reply to an enquiry has its own design, the family's link and the quotation as a file.
      const reply = item.channel === 'Email' && api ? await replyMail(api, school, item) : undefined
      const external = await deliver(
        reply ? { ...item, body: reply.body } : item,
        cfg,
        reply
          ? reply.page
          : item.channel === 'Email'
            ? await designAs(api, school, (brand) => letterEmail(brand, item))
            : undefined,
        reply?.files,
      )
      if (typeof external === 'string' && external.length) receipt = external
    }
  } catch {
    /* Ambiguous send results need manual reconciliation, never a blind retry. */
  }
  await scoped(db, actor, (tx) =>
    tx.execute(sql`SELECT campus.finish_delivery(${item.id},${receipt})`),
  )
}
const currentSchool = async (tx: Tx) =>
  String((await tx.execute(sql`SELECT campus.school_ctx() AS s`)).rows[0].s)
export type Incoming = {
  id: string
  from: string
  subject: string
  body: string
  received?: string
}
// `known` is the lead, when the message answers an email sent from it.
export async function receive(
  tx: Tx,
  provider: 'Gmail' | 'Outlook' | 'WhatsApp',
  msg: Incoming,
  known?: string,
) {
  if (!msg.id || !msg.from) return false
  const email = provider !== 'WhatsApp'
  const address = email ? msg.from.toLowerCase() : msg.from.replace(/^\+?91(?=\d{10}$)/, '')
  const matches: { lead?: unknown }[] = known
    ? [{ lead: known }]
    : (
        await tx.execute(sql`SELECT lead FROM campus.contacts WHERE lead IS NOT NULL AND
  ${email ? sql`lower(email)` : sql`phone`}=${address} LIMIT 2`)
      ).rows
  // A WhatsApp message from a number the CRM has never seen starts a new lead.
  if (!matches.length && !email) {
    const created = await unknownNumber(tx, await currentSchool(tx), address, 'WhatsApp')
    if (created) matches.push({ lead: created })
  }
  // Never guess which pupil an ambiguous message belongs to.
  if (matches.length !== 1) return false
  const lead = String(matches[0].lead)
  const result =
    await tx.execute(sql`INSERT INTO campus.interactions(school_id,lead,actor,channel,direction,provider,destination,external_id,subject,body,status,created)
 VALUES(campus.school_ctx(),${lead},campus.user_ctx(),${email ? 'Email' : 'WhatsApp'},'Inbound',${provider},${address},${msg.id},${msg.subject},${msg.body.slice(0, 4000)},'Received',coalesce(${msg.received ?? null}::timestamptz,now()))
 ON CONFLICT DO NOTHING`)
  if (result.rowCount) await event(tx, lead, provider + ' · received')
  return !!result.rowCount
}
export async function handleMeta(tx: Tx, c: Account, body: any) {
  for (const entry of body.entry ?? [])
    for (const change of entry.changes ?? []) {
      const { messages = [], statuses = [], metadata } = change.value
      if (metadata?.phone_number_id !== c.phoneId) continue
      for (const msg of messages)
        await receive(tx, 'WhatsApp', {
          id: msg.id,
          from: msg.from,
          subject: '',
          body: msg.text?.body || '[' + msg.type + ']',
        })
      for (const s of statuses) {
        const status = (
          { delivered: 'Delivered', read: 'Read', failed: 'Failed' } as Record<string, string>
        )[s.status]
        if (typeof status !== 'string') continue
        if (status === 'Delivered' || status === 'Failed')
          await reportDelivery(tx, await currentSchool(tx), 'WhatsApp', {
            id: String(s.id),
            status,
            reason: String(s.errors?.[0]?.title ?? '').slice(0, 140),
          })
        await tx.execute(
          sql`UPDATE campus.interactions SET status=${status} WHERE provider='WhatsApp' AND external_id=${s.id} AND direction='Outbound' AND (status='Sent' OR (status='Delivered' AND ${status}='Read'))`,
        )
      }
    }
  return { ok: true }
}
export async function handleCall(tx: Tx, provider: string, c: Account, key: string, body: Account) {
  const id = validId.parse(key)
  const [item] = (
    await tx.execute(
      sql`SELECT i.*,c.consent AND c.phone=i.destination AS allowed FROM campus.interactions i JOIN campus.contacts c ON c.lead=i.lead WHERE i.id=${id} AND i.provider=${provider} AND i.external_id=${body.CallSid || body.Sid || ''} FOR UPDATE OF i`,
    )
  ).rows
  if (!item) throw missing()
  const lead = String(item.lead)
  const status = body.DialCallStatus || body.CallStatus || body.Status
  const seconds = Number(body.DialCallDuration || body.CallDuration || body.Duration || 0)
  if (
    ['completed', 'busy', 'no-answer', 'failed', 'canceled'].includes(status) &&
    (item.status === 'Dialling' || item.status === 'Incoming')
  ) {
    const next = status === 'completed' ? 'Completed' : 'Missed'
    await tx.execute(
      sql`UPDATE campus.interactions SET status=${next},seconds=${Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : 0} WHERE id=${id}`,
    )
    if (next === 'Completed') await markResponse(tx, lead)
    await event(tx, lead, provider + ' · ' + next)
  }
  if (body.RecordingUrl && item.subject === 'Record' && item.allowed) {
    if (item.status !== 'Completed' && status !== 'completed')
      throw new Error('Awaiting final call state')
    const bytes = await recording(c, provider, body.RecordingUrl)
    const kind = formatOf(bytes)
    await saveFile(
      tx,
      lead,
      id,
      'recording.' + (kind === 'audio/wav' ? 'wav' : 'mp3'),
      kind,
      bytes,
      true,
    )
  }
  return { ok: true }
}

// Incoming Twilio Voice webhook. Forward only to the configured agent. Never auto-record inbound calls.
export async function incomingVoice(tx: Tx, c: Account, body: Account) {
  if (!body.CallSid || body.To !== c.from || !body.From) throw missing()
  const phone = body.From.replace(/^\+?91(?=\d{10}$)/, '')
  const contacts = (
    await tx.execute(
      sql`SELECT lead FROM campus.contacts WHERE lead IS NOT NULL AND phone<>'' AND phone=${phone} LIMIT 2`,
    )
  ).rows
  let action = ''
  // A caller the CRM has never seen becomes a new lead, so a missed call is never lost.
  if (!contacts.length) {
    const created = await unknownNumber(tx, await currentSchool(tx), phone, 'Phone')
    if (created) contacts.push({ lead: created })
  }
  if (contacts.length === 1) {
    const lead = String(contacts[0].lead)
    const result =
      await tx.execute(sql`INSERT INTO campus.interactions(school_id,lead,actor,channel,direction,provider,destination,external_id,status)
 VALUES(campus.school_ctx(),${lead},campus.user_ctx(),'Call','Inbound','Twilio',${phone},${body.CallSid},'Incoming')
 ON CONFLICT DO NOTHING RETURNING id`)
    if (result.rowCount) await event(tx, lead, 'Incoming Twilio call')
    const [log] = (
      await tx.execute(
        sql`SELECT id FROM campus.interactions WHERE provider='Twilio' AND external_id=${body.CallSid} AND lead=${lead}`,
      )
    ).rows
    if (log) action = ' action="' + c.callback + '/' + log.id + '"'
  }
  return '<Response><Dial' + action + '>' + c.agent + '</Dial></Response>'
}
