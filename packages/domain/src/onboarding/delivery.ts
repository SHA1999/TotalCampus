// Sends queued messages to admission families and applies the retention policy.
import {
  fillMessage,
  messageCatalogue,
  type MessageChannel,
  type MessageKind,
  type WaitingMessage,
} from '@campus/contracts'
import { sql, type DB, type Tx } from '@campus/database'
import { Busy, Refused, sendNotification, type Outgoing } from '@campus/integrations'
import { asStaff } from '../access'
import { event, writable } from '../base'
import { design, designedEmail, emailBrand, messageLooks } from '../emails'
import {
  messageRoute,
  messageRule,
  messageSender,
  messageSettings,
  pickChannel,
  placeMessage,
  smsText,
  stillNeeded,
  templateValues,
  tryNextChannel,
} from '../messaging'
import { automation } from '../workflow'
import { settingsOf } from './common'
import { placeSignIns } from '../familySignIn'
import { detailsUrl, linkUrl } from './family'
import { activationToken } from './links'

// Links are rendered here, at send time, from the case's current link version. They are never stored.
async function linkFiller(tx: Tx, school: string, onboarding: string | null, texts: string[]) {
  const links: Record<string, string> = {}
  if (onboarding) {
    const [c] = (
      await tx.execute(
        sql`SELECT id,link_version,link_expires FROM campus.onboardings WHERE id=${onboarding}`,
      )
    ).rows
    links['{link}'] = linkUrl(school, {
      id: String(c.id),
      link_version: Number(c.link_version),
      link_expires: String(c.link_expires),
    })
  }
  for (const [token, login] of texts.join('\n').matchAll(/\{activation:([a-z0-9_-]+)\}/g)) {
    if (links[token]) continue
    const [a] = (
      await tx.execute(sql`SELECT extract(epoch FROM created)::bigint AS at FROM campus.account_activations
        WHERE login=${login} AND used IS NULL`)
    ).rows
    links[token] = a
      ? detailsUrl(school, activationToken(school, login, Number(a.at)).token)
      : 'the school office'
  }
  return (text: string) =>
    text.replace(/\{link\}|\{activation:[a-z0-9_-]+\}/g, (t) => links[t] ?? t)
}

// Reminders and review requests are not urgent, so they keep to the school's sending hours.
const daytime = (s: { opens: number; closes: number }) =>
  sql`(m.purpose NOT IN ('Reminder','Review request')
    OR extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata') BETWEEN ${s.opens}::int AND ${s.closes - 1}::int)`

// Chooses a channel for review requests whose day has come.
async function placeScheduled(tx: Tx, school: string) {
  const s = await messageSettings(tx)
  const { rows } =
    await tx.execute(sql`SELECT m.id,m.lead_id,e.student,e.guardian,e.phone,coalesce(k.email,'') AS email,
      (SELECT name FROM campus.schools) AS school
    FROM campus.lead_messages m JOIN campus.enquiries e ON (e.school_id,e.id)=(m.school_id,m.lead_id)
    LEFT JOIN campus.contacts k ON (k.school_id,k.lead)=(m.school_id,m.lead_id)
    WHERE m.status='Scheduled' AND m.send_after<=now() AND ${daytime(s)} ORDER BY m.send_after LIMIT 20
    FOR UPDATE OF m SKIP LOCKED`)
  if (!rows.length) return
  const rule = await messageRule(tx, 'Review request')
  for (const m of rows) {
    if (!rule.enabled || !s.reviewUrl) {
      await tx.execute(sql`UPDATE campus.lead_messages SET status='Cancelled',detail='The review request is turned off.',
        updated=now() WHERE id=${String(m.id)}`)
      continue
    }
    const facts = {
      guardian: String(m.guardian),
      student: String(m.student),
      first_name: String(m.student).split(' ')[0],
      school: String(m.school),
      review_link: s.reviewUrl,
    }
    // The key moves on so the schedule and the message are two rows, each with its own outcome.
    await tx.execute(sql`UPDATE campus.lead_messages SET status='Cancelled',detail='Due. The message follows.',
      updated=now() WHERE id=${String(m.id)}`)
    await placeMessage(
      tx,
      school,
      {
        kind: 'Review request',
        lead: String(m.lead_id),
        phone: String(m.phone),
        email: String(m.email),
      },
      {
        key: 'review:send',
        onboarding: null,
        subject: fillMessage(rule.subject, facts),
        body: fillMessage(rule.body, facts),
        facts,
      },
    )
  }
}

type Claimed = { row: string; lead: string; attempts: number; purpose: MessageKind } & (
  { item: Outgoing; why?: undefined } | { item?: undefined; why: string }
)
async function claim(tx: Tx, school: string): Promise<Claimed | undefined> {
  const s = await messageSettings(tx)
  const [m] = (
    await tx.execute(sql`UPDATE campus.lead_messages SET status='Sending',attempts=attempts+1,updated=now() WHERE id=(
      SELECT m.id FROM campus.lead_messages m WHERE m.status='Queued' AND m.send_after<=now() AND ${daytime(s)}
      ORDER BY m.created LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id,lead_id,onboarding_id,purpose,channel,destination,subject,body,facts,attempts`)
  ).rows
  if (!m) return
  const purpose = m.purpose as MessageKind
  const channel = m.channel as MessageChannel
  const base = { row: String(m.id), lead: String(m.lead_id), attempts: Number(m.attempts), purpose }
  // The settings, the consent or the limit may have changed since the message was queued.
  const email = channel === 'Email'
  const still = await pickChannel(
    tx,
    school,
    {
      kind: purpose,
      lead: base.lead,
      phone: email ? '' : String(m.destination),
      email: email ? String(m.destination) : '',
    },
    [],
    channel,
  )
  if (!still.channel) return { ...base, why: still.why }
  const rule = await messageRule(tx, purpose)
  const facts = m.facts as Record<string, string>
  const fill = await linkFiller(tx, school, m.onboarding_id ? String(m.onboarding_id) : null, [
    String(m.body),
    ...Object.values(facts),
  ])
  const filled = Object.fromEntries(
    Object.entries(facts).map(([k, v]) => [k, fill(channel === 'SMS' ? smsText(v) : v)]),
  )
  const body = fill(String(m.body))
  if (channel === 'SMS')
    await tx.execute(
      sql`UPDATE campus.lead_messages SET parts=campus.sms_parts(${body}) WHERE id=${base.row}`,
    )
  const subject = String(m.subject)
  return {
    ...base,
    item: {
      id: base.row,
      channel,
      destination: String(m.destination),
      subject,
      body,
      page: email
        ? await design(async () =>
            designedEmail(await emailBrand(tx), messageLooks[purpose], { subject, body }, filled),
          )
        : undefined,
      template:
        channel === 'SMS' ? rule.smsTemplate : channel === 'WhatsApp' ? rule.whatsappTemplate : '',
      values: templateValues(rule.body, filled),
    },
  }
}

export async function deliverOnboardingMessages(db: DB, school: string, batch = 5) {
  await asStaff(db, automation(school), async (tx) => {
    await placeScheduled(tx, school)
    await placeSignIns(tx, school)
  })
  for (let i = 0; i < batch; i++) {
    const next = await asStaff(db, automation(school), async (tx) => {
      const c = await claim(tx, school)
      const sender =
        c?.item && messageSender(school, c.item.channel, (await messageRoute(tx)).smsProvider)
      return c && { ...c, sender }
    })
    if (!next) return
    let status = 'Review',
      detail = '',
      external: string | null = null
    if (!next.item || !next.sender) {
      status = 'Skipped'
      detail = next.why ?? 'not connected'
    } else
      try {
        const id = await sendNotification(next.item, next.sender.provider, next.sender.account)
        if (typeof id === 'string' && id) {
          status = 'Sent'
          external = id
        } else detail = 'The provider gave no message ID. Check before sending again.'
      } catch (err) {
        if (err instanceof Refused) {
          status = 'Refused'
          detail = err.message
        } else if (err instanceof Busy) {
          status = next.attempts < 5 ? 'Queued' : 'Refused'
          detail = 'The provider was busy.'
        } else detail = 'The provider answer was unclear. Check before sending again.'
      }
    await asStaff(db, automation(school), async (tx) => {
      await tx.execute(sql`UPDATE campus.lead_messages SET status=${status},detail=${detail.slice(0, 200)},
        external_id=${external},updated=now(),
        send_after=CASE WHEN ${status}='Queued' THEN now()+make_interval(mins=>power(2,attempts-1)::int) ELSE send_after END
        WHERE id=${next.row}`)
      if (status === 'Refused' || status === 'Skipped') await tryNextChannel(tx, school, next.row)
      if (status === 'Sent' && next.item && next.purpose === 'Review request')
        await event(
          tx,
          next.lead,
          messageCatalogue[next.purpose].name + ' sent by ' + next.item.channel,
        )
    })
  }
}

// Messages no channel could carry, ready for staff to send from their own phone or mailbox.
export async function waitingMessages(tx: Tx): Promise<{ messages: WaitingMessage[] }> {
  await writable(tx)
  const { rows } =
    await tx.execute(sql`SELECT m.id,m.lead_id AS lead,m.onboarding_id,m.purpose AS kind,m.subject,m.body,m.detail,
      m.created,e.student,coalesce(m.facts->>'guardian',o.guardian,e.guardian) AS guardian,
      coalesce(m.phone,o.phone,e.phone) AS phone,coalesce(m.email,nullif(o.email,''),k.email,'') AS email,campus.school_ctx() AS school
    FROM campus.lead_messages m JOIN campus.enquiries e ON (e.school_id,e.id)=(m.school_id,m.lead_id)
    LEFT JOIN campus.contacts k ON (k.school_id,k.lead)=(m.school_id,m.lead_id)
    LEFT JOIN campus.onboardings o ON (o.school_id,o.id)=(m.school_id,m.onboarding_id)
    WHERE ${stillNeeded} ORDER BY m.created,m.id LIMIT 200`)
  const messages: WaitingMessage[] = []
  for (const { onboarding_id, school, ...m } of rows) {
    const fill = await linkFiller(
      tx,
      String(school),
      onboarding_id ? String(onboarding_id) : null,
      [String(m.body)],
    )
    messages.push({ ...m, body: fill(String(m.body)) } as unknown as WaitingMessage)
  }
  return { messages }
}

// Ended cases lose their personal data after the retention period; admitted students' uploads lose
// their file contents after the document retention period. Hashes and outcomes stay for the audit.
export async function applyRetention(db: DB, school: string) {
  return asStaff(db, automation(school), async (tx) => {
    const s = await settingsOf(tx)
    const cleared =
      await tx.execute(sql`UPDATE campus.onboardings SET draft='{}',submitted=NULL,prefill='{}',
      identity_sealed=NULL,ended=left(ended||' · personal data removed',200),version=version+1
      WHERE state IN ('Cancelled','Rejected') AND updated<now()-make_interval(days=>${s.retentionDays})
        AND ended NOT LIKE '%personal data removed%'`)
    await tx.execute(sql`UPDATE campus.onboarding_documents d SET payload=NULL,object_key=NULL,purged=now()
      FROM campus.onboardings o WHERE (o.school_id,o.id)=(d.school_id,d.onboarding_id) AND d.purged IS NULL
        AND ((o.state IN ('Cancelled','Rejected') AND o.updated<now()-make_interval(days=>${s.retentionDays}))
          OR (o.state='Completed' AND o.completed<now()-make_interval(days=>${s.documentRetentionDays})))`)
    await tx.execute(sql`DELETE FROM campus.onboarding_matches m USING campus.onboardings o
      WHERE (o.school_id,o.id)=(m.school_id,m.onboarding_id) AND o.state IN ('Cancelled','Rejected') AND o.submitted IS NULL
        AND o.ended LIKE '%personal data removed%'`)
    return cleared.rowCount ?? 0
  })
}
