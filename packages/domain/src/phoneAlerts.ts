import { readFileSync } from 'node:fs'
import { phonePlatforms, type NotificationEvent, type PhoneTap } from '@campus/contracts'
import { scoped, sql, type DB } from '@campus/database'
import { pushSender, type GoogleKey, type PhoneAlert, type PushSender } from '@campus/integrations'
import { staffOnly } from './accounts'

// One key of Google and one of Apple serve every school, because there is one app. They stay in files on
// the server. Without them, or outside live use, nothing is sent and the app does not offer phone alerts.
let sender: PushSender | undefined
function phoneSender() {
  if (sender) return sender
  const env = process.env
  if (!staffOnly() || env.TC_LIVE !== '1') return (sender = pushSender({}))
  const { TC_FCM_FILE: google, TC_APNS_FILE: apple, TC_APNS_KEY: id, TC_APNS_TEAM: team } = env
  return (sender = pushSender({
    google: google ? (JSON.parse(readFileSync(google, 'utf8')) as GoogleKey) : undefined,
    apple:
      apple && id && team
        ? { team, id, key: readFileSync(apple, 'utf8'), app: 'app.campusweave.family' }
        : undefined,
    // For an app that was built for testing instead of installed from the store.
    servers: env.TC_APNS_TEST === '1' ? { apple: 'https://api.sandbox.push.apple.com' } : {},
  }))
}
export const phonesReached = () => phonePlatforms.filter((x) => phoneSender().ready(x))

type Claimed = {
  id: string
  event: NotificationEvent
  student: string
  subject: string
  body: string
  facts: { trip?: string; noticeId?: string; thread?: string }
  phones: { id: string; platform: 'ios' | 'android'; address: string }[]
}
function phoneAlert(school: string, x: Claimed): PhoneAlert {
  const bus = x.event === 'Bus near' || x.event === 'Bus arrived'
  const { trip, noticeId: notice, thread } = x.facts
  const tap: PhoneTap = { school, event: x.event, studentId: x.student, notice, thread }
  return {
    title: x.subject,
    body: x.body,
    channel: bus ? 'bus' : 'school',
    // "At school" takes the place of "10 minutes away".
    tag: bus && trip ? trip : x.id,
    urgent: bus,
    lasts: bus ? 300 : 86400,
    data: JSON.parse(JSON.stringify(tap)) as Record<string, string>,
  }
}

// Worker: sends waiting alerts to phones. It runs beside the rest, so nothing slow holds up a bus alert.
// Gives how many it handled.
export async function sendPhoneAlerts(db: DB, push = phoneSender()) {
  const schools = (await db.execute(sql`SELECT id FROM campus.schools ORDER BY id`)).rows
  let handled = 0
  for (const { id } of schools) {
    const school = String(id)
    const actor = { school, user: 'worker' }
    const claimed = await scoped(db, actor, async (tx) => {
      await tx.execute(sql`SELECT campus.fan_out_notifications()`)
      return (await tx.execute(sql`SELECT * FROM campus.claim_phone_alerts(50)`))
        .rows as unknown as Claimed[]
    })
    handled += claimed.length
    await Promise.all(
      claimed.map(async (x) => {
        const alert = phoneAlert(school, x)
        const results = await Promise.all(
          x.phones.map((phone) => push.send(phone.platform, phone.address, alert)),
        )
        const gone = x.phones.filter((_, i) => results[i] === 'Gone').map((phone) => phone.id)
        const refused = results.find((r) => typeof r === 'object')?.refused
        const [outcome, note] = results.includes('Sent')
          ? ['Sent', '']
          : results.includes('Again')
            ? ['Again', 'Google or Apple did not answer.']
            : refused
              ? ['Skipped', refused + '.']
              : ['Failed', 'The app is no longer on this phone.']
        await scoped(db, actor, (tx) =>
          tx.execute(
            sql`SELECT campus.finish_phone_alert(${x.id},${outcome},${note},${`{${gone.join(',')}}`}::uuid[])`,
          ),
        )
      }),
    )
  }
  return handled
}
