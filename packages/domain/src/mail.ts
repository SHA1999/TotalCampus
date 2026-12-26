// Incoming email. Mail from a lead joins their conversation. Mail from anyone else waits for staff.
import { randomUUID } from 'node:crypto'
import { mailWords, type Command, type UnknownMail } from '@campus/contracts'
import { sql, type DB, type Tx } from '@campus/database'
import { pullGmail, pullOutlook, type Account, type Mail } from '@campus/integrations'
import { asStaff } from './access'
import { account, askProvider } from './accounts'
import { event, missing, Problem } from './base'
import { receive } from './delivery'
import { reportDelivery } from './messaging'
import { showThanks, thankSender } from './thanks'

type MailProvider = 'Gmail' | 'Outlook'
type Run = <T>(op: (tx: Tx) => Promise<T>) => Promise<T>

const leadsWith = async (tx: Tx, address: string) =>
  Number(
    (
      await tx.execute(
        sql`SELECT count(*) AS n FROM campus.contacts WHERE lead IS NOT NULL AND lower(email)=${address}`,
      )
    ).rows[0].n,
  )

// The messages this school has not stored yet, so a check does not read the same mail again.
const unseen = async (tx: Tx, provider: MailProvider, ids: string[]) => {
  if (!ids.length) return []
  const list = sql`${sql.param(ids)}::text[]`
  const { rows } =
    await tx.execute(sql`SELECT external_id AS id FROM campus.interactions WHERE provider=${provider} AND external_id=ANY(${list})
      UNION SELECT external_id FROM campus.unknown_mail WHERE provider=${provider} AND external_id=ANY(${list})`)
  const known = new Set(rows.map((r) => String(r.id)))
  return ids.filter((id) => !known.has(id))
}

async function keep(tx: Tx, provider: MailProvider, m: Mail, known: boolean) {
  const [dismissed] = (
    await tx.execute(
      sql`SELECT FROM campus.unknown_mail WHERE sender=${m.from} AND status='Dismissed' LIMIT 1`,
    )
  ).rows
  // Mail from a family with leads is always shown.
  const status = known ? 'New' : dismissed ? 'Dismissed' : m.automatic ? 'Automatic' : 'New'
  const text = (value: string, max: number) => (status === 'New' ? value.slice(0, max) : '')
  const done =
    await tx.execute(sql`INSERT INTO campus.unknown_mail(school_id,provider,external_id,sender,sender_name,subject,body,received,status)
      VALUES(campus.school_ctx(),${provider},${m.id},${m.from},${text(m.name, 80)},${text(m.subject, 200)},
        ${text(m.body, 4000)},${m.received},${status}) ON CONFLICT DO NOTHING`)
  const stored = status === 'New' && !!done.rowCount
  if (stored && !known) await thankSender(tx, provider, m)
  return stored
}

// Moves a sender's waiting mail into the conversation of their lead.
async function attach(tx: Tx, sender: string, lead: string, only: string | null = null) {
  const { rows } = await tx.execute(sql`UPDATE campus.unknown_mail SET status='Added',lead=${lead},
    decided_by=campus.user_ctx() WHERE sender=${sender} AND status='New'
    AND (${only}::uuid IS NULL OR id=${only}::uuid) RETURNING provider,external_id,subject,body,received,seen`)
  for (const m of rows)
    await tx.execute(sql`INSERT INTO campus.interactions(school_id,lead,actor,channel,direction,provider,destination,external_id,subject,body,status,created,seen)
      VALUES(campus.school_ctx(),${lead},campus.user_ctx(),'Email','Inbound',${m.provider},${sender},${m.external_id},
        ${m.subject},${m.body},'Received',${m.received},${m.seen}) ON CONFLICT DO NOTHING`)
  if (rows.length) await showThanks(tx, sender, lead)
  return rows.length
}

// The lead whose email this one answers, for a parent whose address is on several leads. Gmail names the
// conversation. Otherwise the subject decides, and only when one of the leads was sent it.
async function answered(tx: Tx, provider: MailProvider, m: Mail) {
  const mine = sql`SELECT lead FROM campus.contacts WHERE lead IS NOT NULL AND lower(email)=${m.from}`
  const one = (rows: Record<string, unknown>[]) =>
    rows.length === 1 ? String(rows[0].lead) : undefined
  if (m.thread) {
    const lead = one(
      (
        await tx.execute(sql`SELECT lead FROM campus.interactions WHERE provider=${provider}
            AND external_id=${m.thread} AND lead IN (${mine})
          UNION SELECT lead_id FROM campus.lead_messages WHERE channel='Email'
            AND external_id=${m.thread} AND lead_id IN (${mine})`)
      ).rows,
    )
    if (lead) return lead
  }
  const subject = m.subject.match(/^\s*(?:re|aw|sv)\s*:\s*(.+)$/i)?.[1].trim()
  if (!subject) return undefined
  return one(
    (
      await tx.execute(sql`SELECT lead FROM campus.interactions WHERE provider=${provider} AND direction='Outbound'
          AND external_id IS NOT NULL AND lower(destination)=${m.from} AND subject=${subject}
          AND created>now()-interval '30 days' AND lead IN (${mine})
        UNION SELECT lead_id FROM campus.lead_messages WHERE channel='Email' AND external_id IS NOT NULL
          AND lower(destination)=${m.from} AND subject=${subject}
          AND created>now()-interval '30 days' AND lead_id IN (${mine})`)
    ).rows,
  )
}

// An email of ours came back. The conversation shows why and its owner gets an alert. An automatic
// message tries the family's next channel.
async function bounced(tx: Tx, provider: MailProvider, m: Mail) {
  const { to, subject, reason } = m.returned!
  if (!to.length) return
  const people = sql`${sql.param(to)}::text[]`
  // Outlook does not say which email came back, so the newest one with that subject is taken.
  const which = m.thread
    ? sql`external_id=${m.thread}`
    : sql`subject=${subject} AND created>now()-interval '7 days'`
  const [sent] = (
    await tx.execute(sql`UPDATE campus.interactions SET status='Failed',detail=${reason} WHERE id=(
      SELECT id FROM campus.interactions WHERE provider=${provider} AND channel='Email' AND direction='Outbound'
        AND status='Sent' AND lower(destination)=ANY(${people}) AND ${which}
      ORDER BY created DESC LIMIT 1) RETURNING lead`)
  ).rows
  await tx.execute(sql`UPDATE campus.enquiry_replies SET status='Failed',detail=${reason},updated=now()
    WHERE status='Sent' AND sender=ANY(${people}) AND ${m.thread ? which : sql`subject=${subject}`}`)
  if (sent) return event(tx, String(sent.lead), provider + ' · not delivered')
  const [auto] = m.thread
    ? [{ id: m.thread }]
    : (
        await tx.execute(sql`SELECT external_id AS id FROM campus.lead_messages WHERE channel='Email' AND status='Sent'
          AND external_id IS NOT NULL AND lower(destination)=ANY(${people}) AND ${which}
          ORDER BY created DESC LIMIT 1`)
      ).rows
  if (!auto) return
  const [{ school }] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows
  await reportDelivery(tx, String(school), 'Email', {
    id: String(auto.id),
    status: 'Failed',
    reason,
  })
}

// Reads the new mail of one mailbox. `run` opens a transaction, so none stays open during the download.
export async function checkMailbox(run: Run, provider: MailProvider, c: Account) {
  const fresh = (ids: string[]) => run((tx) => unseen(tx, provider, ids))
  try {
    const mail = await askProvider(
      provider,
      () => (provider === 'Gmail' ? pullGmail : pullOutlook)(c, fresh),
      'A school administrator can replace it in CRM settings, under Connectors.',
    )
    return await run(async (tx) => {
      let imported = 0
      let waiting = 0
      for (const m of mail) {
        if (!m.id || !m.from || m.from.length > 200) continue
        if (m.returned) await bounced(tx, provider, m)
        // An address on two leads, such as siblings, is never guessed. That mail waits for staff too,
        // unless it answers an email from one of them.
        const leads = await leadsWith(tx, m.from)
        const lead = leads > 1 ? await answered(tx, provider, m) : undefined
        if (leads === 1 || lead) imported += Number(await receive(tx, provider, m, lead))
        else waiting += Number(await keep(tx, provider, m, leads > 0))
      }
      // Someone may have added the sender as a lead by hand since the last check.
      const { rows } =
        await tx.execute(sql`SELECT u.sender,min(c.lead::text) AS lead FROM (SELECT DISTINCT sender FROM campus.unknown_mail
          WHERE status='New') u JOIN campus.contacts c ON lower(c.email)=u.sender AND c.lead IS NOT NULL
          GROUP BY u.sender HAVING count(*)=1`)
      for (const r of rows) {
        imported += await attach(tx, String(r.sender), String(r.lead))
        await event(tx, String(r.lead), provider + ' · received')
      }
      // Mail that nobody turned into a lead is not kept for long. A dismissed sender stays dismissed.
      await tx.execute(
        sql`DELETE FROM campus.unknown_mail WHERE status<>'Dismissed' AND created<now()-interval '30 days'`,
      )
      // Someone who writes again after a year is thanked again.
      await tx.execute(
        sql`DELETE FROM campus.enquiry_replies WHERE created<now()-interval '1 year'`,
      )
      await noteCheck(tx, provider, '')
      return { imported, waiting, checked: mail.length }
    })
  } catch (err) {
    await run((tx) =>
      noteCheck(
        tx,
        provider,
        err instanceof Problem
          ? err.message
          : 'The mail could not be saved. Try again in a few minutes.',
      ),
    )
    throw err
  }
}
const noteCheck = (tx: Tx, provider: MailProvider, problem: string) =>
  tx.execute(sql`INSERT INTO campus.mail_checks(school_id,provider,checked,problem)
    VALUES(campus.school_ctx(),${provider},now(),${problem})
    ON CONFLICT(school_id,provider) DO UPDATE SET checked=excluded.checked,problem=excluded.problem`)

// Run by the worker. Every connected mailbox is read every two minutes.
const every = 120_000
let next = 0
export async function checkMailboxes(db: DB, api: DB, now = Date.now()) {
  if (now < next) return
  next = now + every
  const schools = (await db.execute(sql`SELECT id FROM campus.schools ORDER BY id`)).rows
  for (const { id } of schools) {
    const school = String(id)
    const run: Run = (op) => asStaff(api, { school, user: 'staff-' + school }, op)
    for (const provider of ['Gmail', 'Outlook'] as const) {
      const c = account(school, provider)
      if (!c) continue
      try {
        const off = await run(async (tx) =>
          tx.execute(
            sql`SELECT FROM campus.preferences WHERE provider=${provider} AND NOT enabled`,
          ),
        )
        if (!off.rowCount) await checkMailbox(run, provider, c)
      } catch (err) {
        // One school's mailbox never holds up another. The Inbox shows the reason.
        console.error('Mailbox check failed.', err instanceof Error ? err.name : 'mail error')
      }
    }
  }
}

export async function unknownMail(tx: Tx): Promise<UnknownMail> {
  const { rows } =
    await tx.execute(sql`SELECT u.id,provider,sender,sender_name AS name,subject,body,received,seen IS NOT NULL AS seen,
      (SELECT coalesce(json_agg(json_build_object('id',e.id,'student',e.student) ORDER BY e.student,e.id),'[]')
        FROM campus.contacts c JOIN campus.enquiries e ON (e.school_id,e.id)=(c.school_id,c.lead)
        WHERE lower(c.email)=u.sender) AS leads,
      (SELECT json_build_object('status',r.status,'detail',r.detail) FROM campus.enquiry_replies r
        WHERE r.sender=u.sender AND r.status<>'Cancelled') AS thanks
      FROM campus.unknown_mail u WHERE status='New' ORDER BY received DESC,u.id LIMIT 200`)
  const checks = (
    await tx.execute(sql`SELECT provider,checked,problem FROM campus.mail_checks ORDER BY provider`)
  ).rows
  const [{ n }] = (
    await tx.execute(
      sql`SELECT count(*)::int AS n FROM campus.unknown_mail WHERE status='Automatic'`,
    )
  ).rows
  return { mail: rows, checks, automatic: Number(n) } as unknown as UnknownMail
}
export const unknownMailCount = async (tx: Tx) =>
  Number(
    (await tx.execute(sql`SELECT count(*) AS n FROM campus.unknown_mail WHERE status='New'`))
      .rows[0].n,
  )

// An email is new until somebody who can answer it has had it on their screen.
export async function markSeen(tx: Tx, c: Extract<Command, { action: 'seen' }>) {
  if (c.lead)
    await tx.execute(sql`UPDATE campus.interactions SET seen=now() WHERE lead=${c.lead} AND seen IS NULL
      AND channel='Email' AND direction='Inbound'`)
  if (c.mail?.length)
    await tx.execute(sql`UPDATE campus.unknown_mail SET seen=now() WHERE seen IS NULL
      AND id=ANY(${sql.param(c.mail)}::uuid[])`)
  return { ok: true }
}

export async function decideMail(
  tx: Tx,
  c: Extract<Command, { action: 'mailLead' | 'dismissMail' }>,
) {
  // Two people deciding about the same family wait for each other here, as captured leads do.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(26,hashtext(campus.school_ctx()))`)
  const [m] = (
    await tx.execute(
      sql`SELECT sender,sender_name AS name,subject,body,status FROM campus.unknown_mail WHERE id=${c.id} FOR UPDATE`,
    )
  ).rows
  if (!m) throw missing()
  if (m.status !== 'New') throw new Problem(409, 'Someone has already dealt with this email.')
  const sender = String(m.sender)
  const found = (
    await tx.execute(
      sql`SELECT lead FROM campus.contacts WHERE lead IS NOT NULL AND lower(email)=${sender}`,
    )
  ).rows.map((r) => String(r.lead))
  // With several children on one address, each email is decided on its own.
  const only = found.length > 1 ? c.id : null
  if (c.action === 'dismissMail') {
    await tx.execute(sql`UPDATE campus.unknown_mail SET status='Dismissed',decided_by=campus.user_ctx(),
      sender_name='',subject='',body='' WHERE sender=${sender} AND status='New'
      AND (${only}::uuid IS NULL OR id=${only}::uuid)`)
    return { ok: true }
  }
  if (c.lead && !found.includes(c.lead))
    throw new Problem(409, 'That lead no longer has this address. Refresh the list.')
  if (!c.lead && found.length > 1)
    throw new Problem(409, 'This address is on more than one lead. Choose the child it is about.')
  const lead = c.lead ?? found[0] ?? randomUUID()
  if (!found.length) {
    const name = String(m.name).trim()
    const text = [m.subject, mailWords(String(m.body), String(m.subject))]
      .filter(Boolean)
      .join(': ')
    await tx.execute(sql`INSERT INTO campus.enquiries(school_id,id,student,guardian,grade,source,phone,follow_up,note,profile)
      VALUES(campus.school_ctx(),${lead},'Name not given',${name.length > 1 ? name : 'Email contact'},NULL,'Email','',NULL,
        ${text.replace(/\s+/g, ' ').trim().slice(0, 500)},'{}'::jsonb)`)
    await tx.execute(sql`UPDATE campus.contacts SET email=${sender} WHERE lead=${lead}`)
    await event(tx, lead, 'Lead created from an email')
  }
  await attach(tx, sender, lead, only)
  return { id: lead }
}
