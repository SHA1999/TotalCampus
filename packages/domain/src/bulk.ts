import { randomUUID } from 'node:crypto'
import { sql, type Tx } from '@campus/database'
import type { Command } from '@campus/contracts'
import { event, invalid, Problem } from './base'
import { communicate } from './communicate'
import { mailProvider } from './accounts'
import { loseDeal } from './managePipeline'
import { caseOpen, goesBack, openCase } from './leadCase'

const leadList = (ids: string[]) =>
  sql`${sql.param([...new Set(ids.map((i) => i.toLowerCase()))])}::uuid[]`

// Moves the selected leads to one stage. Admitted leads stay locked and are skipped.
export async function bulkStage(tx: Tx, c: Extract<Command, { action: 'bulkStage' }>) {
  const lost = c.stage === 'Lost'
  if (lost && !c.lostReason) throw invalid('Enter why these leads were lost.')
  const { rows } = await tx.execute(sql`SELECT e.id,e.stage,e.grade FROM campus.enquiries e
    JOIN campus.contacts k ON (k.school_id,k.lead)=(e.school_id,e.id)
    WHERE e.id=ANY(${leadList(c.leads)}) ORDER BY e.id FOR UPDATE OF e`)
  let changed = 0
  const skipped: { lead: string; reason: string }[] = []
  for (const r of rows) {
    const id = String(r.id)
    const running =
      (lost && r.stage !== 'Lost') || goesBack(String(r.stage), c.stage)
        ? await openCase(tx, id)
        : null
    if (r.stage === 'Admitted') skipped.push({ lead: id, reason: 'Admitted leads are locked.' })
    else if (r.stage === c.stage) skipped.push({ lead: id, reason: 'Already at this stage.' })
    else if (c.stage === 'Applied' && !r.grade)
      skipped.push({ lead: id, reason: 'Add a class first.' })
    else if (running !== null) skipped.push({ lead: id, reason: caseOpen(running) })
    else {
      await tx.execute(sql`UPDATE campus.enquiries SET stage=${c.stage},lost_reason=${lost ? c.lostReason : ''},
        follow_up=CASE WHEN ${lost} THEN NULL ELSE follow_up END,version=version+1,updated=now() WHERE id=${id}`)
      if (lost) await loseDeal(tx, id, c.lostReason)
      await event(
        tx,
        id,
        'Stage changed to ' + c.stage + (lost ? ' · ' + c.lostReason : '') + ' (bulk)',
      )
      changed++
    }
  }
  const found = new Set(rows.map((r) => String(r.id)))
  for (const id of c.leads)
    if (!found.has(id.toLowerCase())) skipped.push({ lead: id, reason: 'Lead not found.' })
  if (!changed && c.leads.length === 1) throw new Problem(409, skipped[0].reason)
  return { changed, skipped }
}

// Sends the same message to each selected lead, personalised with {{guardian}} and {{student}}.
// Each send is its own savepoint, so one lead without opt-in or an email does not stop the rest.
export async function broadcast(
  tx: Tx,
  c: Extract<Command, { action: 'broadcast' }>,
  school: string,
) {
  if (c.channel === 'Email' && !c.subject) throw invalid('Enter a subject.')
  const { rows } = await tx.execute(sql`SELECT e.id,e.student,e.guardian FROM campus.enquiries e
    JOIN campus.contacts k ON (k.school_id,k.lead)=(e.school_id,e.id)
    WHERE e.id=ANY(${leadList(c.leads)}) AND e.stage<>'Lost' ORDER BY e.id`)
  let sent = 0
  const skipped: { lead: string; reason: string }[] = []
  const fill = (s: string, r: Record<string, unknown>) =>
    s
      .replaceAll('{{student}}', () => String(r.student))
      .replaceAll('{{guardian}}', () => String(r.guardian))
  for (const r of rows) {
    try {
      await tx.transaction((sp) =>
        communicate(
          sp as unknown as Tx,
          {
            action: 'interact',
            lead: String(r.id),
            id: randomUUID(),
            channel: c.channel,
            direction: 'Outbound',
            provider: c.channel === 'Email' ? mailProvider(school) : 'WhatsApp',
            subject: c.channel === 'Email' ? fill(c.subject, r).slice(0, 140) : c.subject,
            body: fill(c.body, r).slice(0, 4000),
            record: false,
            live: c.live,
          },
          school,
        ),
      )
      sent++
    } catch (err) {
      if (!(err instanceof Problem)) throw err
      skipped.push({ lead: String(r.id), reason: err.message })
    }
  }
  const found = new Set(rows.map((r) => String(r.id)))
  for (const id of c.leads)
    if (!found.has(id.toLowerCase()))
      skipped.push({ lead: id, reason: 'Lead not found or closed as lost.' })
  return { sent, skipped }
}
