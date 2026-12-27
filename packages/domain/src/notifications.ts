import {
  id as validId,
  messageCommand,
  phoneCommand,
  notificationChannels,
  preferenceCommand,
  readCommand,
  templateCommand,
  threadCommand,
  type Delivery,
  type FamilyInbox,
  type FamilyNotification,
  type FamilyPreference,
  type MessageContact,
  type MessageGuardian,
  type Messages,
  type StudentOption,
  findQuery,
  type MessageThread,
  type NotificationCentre,
  type NotificationChannel,
  type NotificationEvent,
  type NotificationTemplate,
  type Conversation,
  type ThreadMessage,
} from '@campus/contracts'
import { scoped, sql, type DB, type Tx } from '@campus/database'
import { Busy, Refused, sendNotification, type Outgoing } from '@campus/integrations'
import { accounts, connectorReady } from './accounts'
import { messageRoute, messageSender, smsText, templateValues } from './messaging'
import { denied, member, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { alertLooks, designAs, designedEmail } from './emails'
import { phonesReached } from './phoneAlerts'
import { requestOf } from './support'

// Staff: templates, delivery log and which outside channels can send.
export async function notificationCentre(tx: Tx): Promise<NotificationCentre> {
  await requireAccess(tx, 'manageAcademics')
  const templates = (
    await tx.execute(sql`SELECT s.*,coalesce(t.provider_template,'') AS "providerTemplate"
      FROM campus.notification_settings() s LEFT JOIN campus.notification_templates t USING(event,channel)`)
  ).rows as unknown as NotificationTemplate[]
  const log = (
    await tx.execute(sql`SELECT n.id,n.event,n.channel,s.name AS student,g.name AS guardian,n.destination,
      n.subject,n.status,n.detail,n.created,n.updated FROM campus.notifications n
      JOIN campus.students s ON (s.school_id,s.id)=(n.school_id,n.student_id)
      JOIN campus.guardians g ON (g.school_id,g.id)=(n.school_id,n.guardian_id)
      ORDER BY n.created DESC,n.id LIMIT 300`)
  ).rows as unknown as Delivery[]
  const [{ school }] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows as {
    school: string
  }[]
  const saved = connectorReady() ? accounts(school) : {}
  const { smsProvider, channels } = await messageRoute(tx)
  const carried = {
    Email: !!(saved.Gmail || saved.Outlook),
    SMS: smsProvider !== 'None' && !!saved[smsProvider],
    WhatsApp: !!saved.WhatsApp,
    Phone: phonesReached().length > 0,
  }
  const connected = notificationChannels.filter(
    (c): c is Exclude<NotificationChannel, 'In-app'> =>
      c !== 'In-app' && (c === 'Phone' || channels.includes(c)) && carried[c],
  )
  return { templates, log, connected, smsProvider }
}

export async function saveTemplate(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = templateCommand.parse(input)
  const [current] = (
    await tx.execute(sql`SELECT s.enabled,s.subject,s.body,s.version,coalesce(t.provider_template,'') AS template
      FROM campus.notification_settings() s LEFT JOIN campus.notification_templates t USING(event,channel)
      WHERE event=${c.event} AND channel=${c.channel}`)
  ).rows as { enabled: boolean; subject: string; body: string; version: number; template: string }[]
  // The words on a phone are the same in every school. A school only turns them on or off.
  if (c.channel === 'Phone') Object.assign(c, { subject: current.subject, body: current.body })
  // A retry of the save that just succeeded.
  if (
    current.enabled === c.enabled &&
    current.subject === c.subject &&
    current.body === c.body &&
    current.template === c.providerTemplate &&
    (current.version === c.version || current.version === c.version + 1)
  )
    return { version: current.version }
  if (current.version !== c.version) throw conflict()
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.notification_templates SET enabled=${c.enabled},subject=${c.subject},
        body=${c.body},provider_template=${c.providerTemplate},version=version+1,actor=campus.user_ctx(),updated=now()
        WHERE event=${c.event} AND channel=${c.channel} AND version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.notification_templates(school_id,event,channel,enabled,subject,body,provider_template,actor)
        VALUES(campus.school_ctx(),${c.event},${c.channel},${c.enabled},${c.subject},${c.body},${c.providerTemplate},campus.user_ctx())
        ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { version: c.version + 1 }
}

// Google lets one Gmail account send 60 emails a minute. The rest of them is left for other messages.
const emailsPerMinute = 50
const emailed = new Map<string, number[]>()
// Services that asked to slow down, by school and channel, and until when.
const resting = new Map<string, number>()
function mustWait(school: string) {
  const now = Date.now()
  const sent = (emailed.get(school) ?? []).filter((at) => at > now - 60000)
  emailed.set(school, sent)
  return (['Email', 'SMS', 'WhatsApp'] as const).filter(
    (channel) =>
      (resting.get(school + ':' + channel) ?? 0) > now ||
      (channel === 'Email' && sent.length >= emailsPerMinute),
  )
}

// Bills that fall due are looked for once a minute.
const reminded = new Map<string, number>()

// Worker: turn committed events into notifications, then send at most a few outside messages per school,
// side by side. True when more may be waiting.
export async function deliverNotifications(db: DB, school: string, api?: DB, batch = 5) {
  await scoped(db, { school, user: 'worker' }, async (tx) => {
    if (Date.now() - (reminded.get(school) ?? 0) > 60000) {
      await tx.execute(sql`SELECT campus.queue_fee_reminders()`)
      reminded.set(school, Date.now())
    }
    await tx.execute(sql`SELECT campus.fan_out_notifications()`)
  })
  // The first goes alone, so a school with nothing to send costs one look.
  if (!(await sendNext(db, school, api))) return false
  const sent = await Promise.all(Array.from({ length: batch - 1 }, () => sendNext(db, school, api)))
  return sent.every(Boolean)
}

// Sends one waiting message. False when there is none that may go now.
async function sendNext(db: DB, school: string, api?: DB) {
  const actor = { school, user: 'worker' }
  const skip = `{${mustWait(school).join(',')}}`
  const { item, route } = await scoped(db, actor, async (tx) => ({
    item: (await tx.execute(sql`SELECT * FROM campus.claim_notification(${skip}::text[])`))
      .rows[0] as unknown as
      | (Outgoing & {
          facts: Record<string, unknown>
          template: string
        })
      | undefined,
    route: await messageRoute(tx),
  }))
  if (!item) return false
  let receipt: string | null = null
  let note: string | null = null
  const sender = messageSender(school, item.channel, route.smsProvider)
  if (!route.channels.includes(item.channel))
    note = item.channel + ' is turned off in CRM settings → Messaging.'
  else if (item.channel === 'SMS' && route.smsProvider === 'None')
    note = 'No SMS service is chosen in CRM settings → Messaging.'
  else if (!sender) note = 'No ' + item.channel + ' connector is set up.'
  else if (sender.provider === 'MSG91' && !item.template)
    note = 'This alert has no MSG91 template ID yet.'
  // The claim counted this message, so the limit is passed only beyond it.
  else if (item.channel === 'SMS' && route.smsUsed > route.smsLimit)
    note = 'The monthly SMS limit is reached.'
  else
    try {
      const sms = item.channel === 'SMS'
      const [wording] = (
        await scoped(db, actor, (tx) =>
          tx.execute(sql`SELECT campus.alert_wording(${item.id}) AS body`),
        )
      ).rows
      if (item.channel === 'Email') emailed.get(school)?.push(Date.now())
      const external = await sendNotification(
        {
          ...item,
          body: sms ? smsText(item.body) : item.body,
          page:
            item.channel === 'Email'
              ? await designAs(api, school, async (brand, tx) => {
                  const [n] = (
                    await tx.execute(
                      sql`SELECT event FROM campus.notifications WHERE id=${item.id}`,
                    )
                  ).rows
                  return designedEmail(
                    brand,
                    alertLooks[n.event as NotificationEvent],
                    item,
                    item.facts,
                  )
                })
              : undefined,
          values: templateValues(
            String(wording?.body ?? ''),
            Object.fromEntries(
              Object.entries(item.facts).map(([k, v]) => [k, sms ? smsText(String(v)) : String(v)]),
            ),
          ),
        },
        sender.provider,
        sender.account,
      )
      if (typeof external === 'string' && external.length) receipt = external
    } catch (err) {
      // Nothing was sent, so it goes back into the queue and the service gets a minute of rest.
      if (err instanceof Busy) {
        resting.set(school + ':' + item.channel, Date.now() + 60000)
        await scoped(db, actor, (tx) =>
          tx.execute(sql`SELECT campus.return_notification(${item.id})`),
        )
        return true
      }
      // A clear refusal is recorded. An unclear result goes to review. Never resend blindly.
      if (err instanceof Refused) note = 'The provider refused it: ' + err.message
    }
  await scoped(db, actor, (tx) =>
    tx.execute(sql`SELECT campus.finish_notification(${item.id},${receipt},${note})`),
  )
  return true
}

// Families: in-app alerts and the events they want on each channel.
export async function familyInbox(tx: Tx): Promise<FamilyInbox> {
  await requireAccess(tx, 'family')
  const notifications = (await tx.execute(sql`SELECT * FROM campus.family_notifications()`))
    .rows as unknown as FamilyNotification[]
  const preferences = (await tx.execute(sql`SELECT * FROM campus.family_preferences()`))
    .rows as unknown as FamilyPreference[]
  return { notifications, unread: notifications.filter((n) => !n.read).length, preferences }
}
export async function readNotifications(tx: Tx, input: unknown) {
  await requireAccess(tx, 'family')
  const { ids } = readCommand.parse(input)
  const [row] = (
    await tx.execute(
      sql`SELECT campus.read_family_notifications(${
        ids
          ? sql`ARRAY[${sql.join(
              ids.map((x) => sql`${x}::uuid`),
              sql`,`,
            )}]::uuid[]`
          : sql`NULL::uuid[]`
      }) AS changed`,
    )
  ).rows
  return { changed: Number(row.changed) }
}
export async function setPreference(tx: Tx, input: unknown) {
  await requireAccess(tx, 'family')
  const c = preferenceCommand.parse(input)
  const [row] = (
    await tx.execute(
      sql`SELECT campus.set_family_preference(${c.event},${c.channel},${c.enabled}) AS ok`,
    )
  ).rows
  if (!row.ok) throw new Problem(403, 'Only a parent linked to a student can change alerts.')
  return c
}

// A parent's phone that shows alerts while the app is closed. It belongs to the sign-in that the app uses.
export async function savePhone(tx: Tx, session: string, input: unknown) {
  await requireAccess(tx, 'family')
  const c = phoneCommand.parse(input)
  const [row] = (
    await tx.execute(sql`SELECT campus.save_phone(${session},${c.platform},${c.address}) AS ok`)
  ).rows
  if (!row.ok) throw new Problem(403, 'Only a parent linked to a student gets alerts.')
  return { saved: true }
}

// Messages between families and staff. The database decides who can see and write in each thread.
export async function messageThreads(tx: Tx): Promise<Messages> {
  const me = await member(tx)
  if (!me.permissions.family && !me.permissions.roster) throw denied()
  const threads = (await tx.execute(sql`SELECT * FROM campus.message_threads()`))
    .rows as unknown as MessageThread[]
  return { threads, unread: threads.filter((t) => t.unread).length }
}
export async function threadMessages(tx: Tx, key: string): Promise<Conversation> {
  const thread = validId.parse(key)
  const [seen] = (await tx.execute(sql`SELECT campus.see_thread(${thread}) AS ok`)).rows
  if (!seen.ok) throw missing()
  const messages = (await tx.execute(sql`SELECT * FROM campus.thread_messages(${thread})`))
    .rows as unknown as ThreadMessage[]
  return { messages, request: await requestOf(tx, thread) }
}
const outcome = (result: string) => {
  if (result === 'denied') throw missing()
  if (result === 'conflict') throw new Problem(409, 'This message ID is already in use.')
}
export async function postMessage(tx: Tx, key: string, input: unknown) {
  const thread = validId.parse(key)
  const c = messageCommand.parse(input)
  const [row] = (
    await tx.execute(sql`SELECT campus.post_family_message(${thread},${c.id},${c.body}) AS result`)
  ).rows
  outcome(String(row.result))
  return { id: c.id }
}
export async function startThread(tx: Tx, input: unknown) {
  const c = threadCommand.parse(input)
  const [row] = (
    await tx.execute(sql`SELECT campus.start_family_thread(${c.id},${c.studentId},${c.guardianId}::uuid,
      ${c.staff}::text,${c.subject},${c.messageId},${c.body}) AS result`)
  ).rows
  outcome(String(row.result))
  return { id: c.id }
}
export async function familyContacts(tx: Tx, key: string) {
  await requireAccess(tx, 'family')
  const student = validId.parse(key)
  return (await tx.execute(sql`SELECT * FROM campus.family_contacts(${student})`))
    .rows as unknown as MessageContact[]
}
export async function messageStudents(tx: Tx, input: unknown) {
  await requireAccess(tx, 'roster')
  const { q } = findQuery.parse(input)
  const { rows } = await tx.execute(sql`SELECT * FROM campus.messageable_students()
    WHERE strpos(lower(name),${q.toLowerCase()})>0 ORDER BY grade,section,name,id LIMIT 20`)
  return rows as unknown as StudentOption[]
}
export async function messageGuardians(tx: Tx, key: string) {
  await requireAccess(tx, 'roster')
  const student = validId.parse(key)
  return (await tx.execute(sql`SELECT * FROM campus.message_guardians(${student})`))
    .rows as unknown as MessageGuardian[]
}
