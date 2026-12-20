// Sends queued onboarding messages and applies the retention policy.
import { sql, type DB } from '@campus/database'
import { notificationProviders, sendNotification, type Outgoing } from '@campus/integrations'
import { account } from '../accounts'
import { asStaff } from '../access'
import { automation } from '../workflow'
import { settingsOf } from './common'
import { activationUrl, linkUrl } from './family'
import { activationToken } from './links'

// Links are rendered here, at send time, from the case's current link version. They are never stored.
export async function deliverOnboardingMessages(db: DB, school: string, batch = 5) {
  for (let i = 0; i < batch; i++) {
    const item = await asStaff(db, automation(school), async (tx) => {
      const [m] = (
        await tx.execute(sql`UPDATE campus.onboarding_messages SET status='Sending',updated=now() WHERE id=(
          SELECT id FROM campus.onboarding_messages WHERE status='Queued' ORDER BY created LIMIT 1 FOR UPDATE SKIP LOCKED)
          RETURNING id,onboarding_id,channel,destination,subject,body`)
      ).rows
      if (!m) return undefined
      const [c] = (
        await tx.execute(
          sql`SELECT id,link_version,link_expires FROM campus.onboardings WHERE id=${m.onboarding_id}`,
        )
      ).rows
      let body = String(m.body).replaceAll(
        '{link}',
        linkUrl(school, {
          id: String(c.id),
          link_version: Number(c.link_version),
          link_expires: String(c.link_expires),
        }),
      )
      for (const [, login] of body.matchAll(/\{activation:([a-z0-9_-]+)\}/g)) {
        const [a] = (
          await tx.execute(sql`SELECT extract(epoch FROM created)::bigint AS at FROM campus.account_activations
            WHERE login=${login} AND used IS NULL`)
        ).rows
        body = body.replace(
          `{activation:${login}}`,
          a
            ? activationUrl(school, activationToken(school, login, Number(a.at)).token)
            : 'the school office',
        )
      }
      return {
        id: String(m.id),
        channel: m.channel,
        destination: String(m.destination),
        subject: String(m.subject),
        body,
      } as Outgoing
    })
    if (!item) return
    const provider = notificationProviders[item.channel]
    const cfg = account(school, provider)
    let status = 'Review',
      detail = '',
      external: string | null = null
    if (!cfg) {
      status = 'Skipped'
      detail = 'No ' + provider + ' connector is set up.'
    } else
      try {
        const id = await sendNotification(item, cfg)
        if (typeof id === 'string' && id) {
          status = 'Sent'
          external = id
        } else detail = 'The provider gave no message ID. Check before sending again.'
      } catch {
        detail = 'The provider answer was unclear. Check before sending again.'
      }
    await asStaff(db, automation(school), (tx) =>
      tx.execute(sql`UPDATE campus.onboarding_messages SET status=${status},detail=${detail},external_id=${external},
        updated=now() WHERE id=${item.id}`),
    )
  }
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
    return cleared.rowCount ?? 0
  })
}
