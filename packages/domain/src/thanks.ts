// A thank-you to someone who emails the school for the first time. Off until a school turns it on.
import { automationLogin, fillMessage } from '@campus/contracts'
import { sql, type DB, type Tx } from '@campus/database'
import { Busy, Refused, sendNotification, type Mail } from '@campus/integrations'
import { asStaff } from './access'
import { account } from './accounts'
import { design, designedEmail, emailBrand, messageLooks } from './emails'
import { messageRoute, messageRule } from './messaging'
import { automation } from './workflow'

type MailProvider = 'Gmail' | 'Outlook'
// A flood of mail must not use up what Gmail lets the school send in a day.
const mostPerDay = 100

const on = async (tx: Tx) =>
  (await messageRule(tx, 'Enquiry')).enabled && (await messageRoute(tx)).channels.includes('Email')

// Answers, forwards and out-of-office notes are not a first enquiry, also when they carry no header that says so.
const notFirst =
  /^\s*((re|aw|sv|fwd?|wg|tr)\s*:|auto(matic|mated)?[\s-]*(reply|response|:)|out of (the )?office|undeliver)/i

// Queues the thank-you for mail that was just stored for staff. The mailbox check calls this.
export async function thankSender(tx: Tx, provider: MailProvider, m: Mail) {
  if (m.automatic || m.unanswerable || notFirst.test(m.subject)) return
  // A mailbox that was just connected also brings older mail.
  if (Date.parse(m.received) < Date.now() - 86_400_000 || !(await on(tx))) return
  // Families of the school's own students know the school already.
  await tx.execute(sql`INSERT INTO campus.enquiry_replies(school_id,sender,sender_name,provider)
    SELECT campus.school_ctx(),${m.from},${m.name.slice(0, 80)},${provider}
    WHERE NOT EXISTS(SELECT FROM campus.guardians WHERE lower(email)=${m.from})
      AND (SELECT count(*) FROM campus.enquiry_replies WHERE created>now()-interval '1 day')<${mostPerDay}
    ON CONFLICT DO NOTHING`)
}

// Anyone can write any name in an email, and this repeats it to the address the email claims to come from.
const nameOf = (name: string) =>
  /^[\p{L}\p{M}][\p{L}\p{M} .'’-]{1,59}$/u.test(name.trim()) ? name.trim() : 'Parent'

// The online application form, when the school takes applications and has a public address.
async function applyLink(tx: Tx, school: string) {
  const site = process.env.TC_PUBLIC_URL?.replace(/\/$/, '')
  if (!site) return ''
  const open = await tx.execute(
    sql`SELECT FROM campus.admission_settings WHERE open AND cardinality(grades)>0`,
  )
  return open.rowCount ? `${site}/apply/${school}` : ''
}
export const applySentence = (link: string) =>
  link && `You can also fill in the application form at ${link} .`

async function claim(tx: Tx, school: string) {
  if (!(await on(tx))) {
    await tx.execute(sql`UPDATE campus.enquiry_replies SET status='Cancelled',updated=now(),
      detail='The thank-you email was turned off.' WHERE status='Queued'`)
    return
  }
  const [r] = (
    await tx.execute(sql`UPDATE campus.enquiry_replies SET status='Sending',attempts=attempts+1,updated=now() WHERE sender=(
      SELECT sender FROM campus.enquiry_replies WHERE status='Queued' AND send_after<=now()
      ORDER BY created LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING sender,sender_name,provider,attempts`)
  ).rows
  if (!r) return
  const sender = String(r.sender)
  const provider = r.provider as MailProvider
  const off = await tx.execute(
    sql`SELECT FROM campus.preferences WHERE provider=${provider} AND NOT enabled`,
  )
  const saved = off.rowCount ? undefined : account(school, provider)
  const rule = await messageRule(tx, 'Enquiry')
  const brand = await emailBrand(tx)
  const link = await applyLink(tx, school)
  const facts = {
    guardian: nameOf(String(r.sender_name)),
    school: brand.school,
    apply_online: applySentence(link),
    apply_link: link,
  }
  const subject = fillMessage(rule.subject, facts)
  const body = fillMessage(rule.body, facts)
  await tx.execute(
    sql`UPDATE campus.enquiry_replies SET subject=${subject.slice(0, 160)},body=${body.slice(0, 2000)} WHERE sender=${sender}`,
  )
  const page = await design(async () =>
    designedEmail(brand, messageLooks.Enquiry, { subject, body }, facts),
  )
  return { sender, provider, saved, attempts: Number(r.attempts), subject, body, page }
}

// Puts the thank-you into the conversation once its sender is a lead, so their answer finds the lead too.
export const showThanks = (tx: Tx, sender: string, lead: string) =>
  tx.execute(sql`INSERT INTO campus.interactions(school_id,lead,actor,channel,direction,provider,destination,external_id,subject,body,status,detail,created)
    SELECT school_id,${lead}::uuid,${automationLogin},'Email','Outbound',provider,sender,external_id,subject,body,status,detail,updated
    FROM campus.enquiry_replies WHERE sender=${sender} AND external_id IS NOT NULL AND status IN ('Sent','Failed')
    ON CONFLICT DO NOTHING`)

export async function sendThanks(api: DB, school: string, batch = 5) {
  for (let i = 0; i < batch; i++) {
    const next = await asStaff(api, automation(school), (tx) => claim(tx, school))
    if (!next) return
    let status = 'Review'
    let detail = ''
    let external: string | null = null
    if (!next.saved) {
      status = 'Failed'
      detail = next.provider + ' is not connected.'
    } else
      try {
        external =
          (await sendNotification(
            {
              id: next.sender,
              channel: 'Email',
              destination: next.sender,
              subject: next.subject,
              body: next.body,
              page: next.page,
              automatic: true,
            },
            next.provider,
            next.saved,
          )) || null
        if (external) status = 'Sent'
      } catch (err) {
        if (err instanceof Refused) {
          status = 'Failed'
          detail = err.message
        } else if (err instanceof Busy) {
          status = next.attempts < 5 ? 'Queued' : 'Failed'
          detail = next.provider + ' was busy.'
        }
      }
    if (status === 'Review') detail = 'It may not have been sent. Check the mailbox.'
    await asStaff(api, automation(school), async (tx) => {
      await tx.execute(sql`UPDATE campus.enquiry_replies SET status=${status},detail=${detail.slice(0, 200)},
        external_id=${external},updated=now(),
        send_after=CASE WHEN ${status}='Queued' THEN now()+make_interval(mins=>power(2,attempts-1)::int) ELSE send_after END
        WHERE sender=${next.sender}`)
      // Staff can be quicker than the thank-you.
      const [added] = (
        await tx.execute(sql`SELECT lead FROM campus.unknown_mail WHERE sender=${next.sender}
          AND status='Added' ORDER BY received LIMIT 1`)
      ).rows
      if (added) await showThanks(tx, next.sender, String(added.lead))
    })
  }
}
