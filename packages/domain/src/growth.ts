import { sql, type Tx, type DB } from '@campus/database'
import type { Command } from '@campus/contracts'
import { event, invalid, missing, Problem } from './base'
import { conflict } from './conflict'
import { account, staffOnly, mailProvider } from './accounts'

type Of<A extends Command['action']> = Extract<Command, { action: A }>

// Campaigns and their spend. Leads join a campaign by its name in their Campaign field.
export async function manageCampaign(tx: Tx, c: Of<'campaign'> | Of<'removeCampaign'>) {
  if (c.action === 'removeCampaign') {
    if (!(await tx.execute(sql`DELETE FROM campus.campaigns WHERE id=${c.id}`)).rowCount)
      throw missing()
    return { ok: true }
  }
  if (c.ends && c.ends < c.starts) throw invalid('The end date is before the start date.')
  const spend = c.spend * 100
  try {
    const done =
      c.version === 0
        ? await tx.execute(sql`INSERT INTO campus.campaigns(school_id,id,name,source,starts,ends,spend,active)
          VALUES(campus.school_ctx(),${c.id},${c.name},${c.source},${c.starts},${c.ends},${spend},${c.active})
          ON CONFLICT(school_id,id) DO NOTHING`)
        : await tx.execute(sql`UPDATE campus.campaigns SET name=${c.name},source=${c.source},starts=${c.starts},
          ends=${c.ends},spend=${spend},active=${c.active},version=version+1 WHERE id=${c.id} AND version=${c.version}`)
    if (!done.rowCount) throw conflict()
  } catch (err) {
    if ((err as { cause?: { code?: string } }).cause?.code === '23505')
      throw new Problem(409, 'Another campaign already has this name.')
    throw err
  }
  return { ok: true }
}

export async function manageSequence(
  tx: Tx,
  c: Of<'sequence'> | Of<'removeSequence'> | Of<'stopSequence'>,
) {
  if (c.action === 'stopSequence') {
    const done =
      await tx.execute(sql`UPDATE campus.sequence_runs SET status='Stopped',reason='Stopped by staff'
      WHERE lead=${c.lead} AND status='Active'`)
    if (!done.rowCount) throw new Problem(409, 'No sequence is running for this lead.')
    await event(tx, c.lead, 'Sequence stopped')
    return { ok: true }
  }
  if (c.action === 'removeSequence') {
    if (!(await tx.execute(sql`DELETE FROM campus.sequences WHERE id=${c.id}`)).rowCount)
      throw missing()
    return { ok: true }
  }
  for (const [i, s] of c.steps.entries()) {
    if (i && s.days < c.steps[i - 1].days)
      throw invalid('List the steps in order: each step’s day must not be before the one above.')
    if (s.channel !== 'Task' && !s.body)
      throw invalid('Write the message for step ' + (i + 1) + '.')
    if (s.channel === 'Task' && !s.subject && !s.body)
      throw invalid('Name the task for step ' + (i + 1) + '.')
    if (s.channel === 'Email' && !s.subject)
      throw invalid('Add a subject for step ' + (i + 1) + '.')
  }
  const sources = sql`${sql.param(c.sources)}::text[]`
  const steps = JSON.stringify(c.steps)
  const done =
    c.version === 0
      ? await tx.execute(sql`INSERT INTO campus.sequences(school_id,id,name,stage,sources,steps,active)
        VALUES(campus.school_ctx(),${c.id},${c.name},${c.stage},${sources},${steps}::jsonb,${c.active})
        ON CONFLICT(school_id,id) DO NOTHING`)
      : await tx.execute(sql`UPDATE campus.sequences SET name=${c.name},stage=${c.stage},sources=${sources},
        steps=${steps}::jsonb,active=${c.active},version=version+1 WHERE id=${c.id} AND version=${c.version}`)
  if (!done.rowCount) throw conflict()
  return { ok: true }
}

// Books or updates a visit. A new visit moves a New or Contacted lead to Visit scheduled.
export async function saveVisit(tx: Tx, c: Of<'visit'>) {
  const starts = new Date(c.starts)
  if (c.version === 0) {
    if (c.status !== 'Scheduled') throw invalid('A new visit starts as Scheduled.')
    if (starts.getTime() < Date.now() - 3600000) throw invalid('Choose a time in the future.')
    const [lead] = (
      await tx.execute(sql`SELECT stage FROM campus.enquiries WHERE id=${c.lead} FOR UPDATE`)
    ).rows
    if (lead && ['Admitted', 'Lost'].includes(String(lead.stage)))
      throw new Problem(
        409,
        lead.stage === 'Lost'
          ? 'This lead is closed as Lost. Reopen it before you book a visit.'
          : 'This student has already been admitted.',
      )
    const done =
      await tx.execute(sql`INSERT INTO campus.visits(school_id,id,lead,kind,starts,host,note)
      VALUES(campus.school_ctx(),${c.id},${c.lead},${c.kind},${c.starts},${c.host},${c.note})
      ON CONFLICT(school_id,id) DO NOTHING`)
    if (!done.rowCount) throw conflict()
    const moved =
      await tx.execute(sql`UPDATE campus.enquiries SET stage='Visit scheduled',version=version+1,updated=now()
      WHERE id=${c.lead} AND stage IN ('New','Contacted')`)
    if (moved.rowCount) await event(tx, c.lead, 'Stage changed to Visit scheduled')
    await event(tx, c.lead, c.kind + ' booked')
  } else {
    const day = (at: Date) =>
      new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(at)
    if (['Attended', 'No show'].includes(c.status) && day(starts) > day(new Date()))
      throw invalid('This visit has not happened yet. If the family came early, change its date.')
    const done =
      await tx.execute(sql`UPDATE campus.visits SET kind=${c.kind},starts=${c.starts},host=${c.host},
      status=${c.status},note=${c.note},version=version+1 WHERE id=${c.id} AND lead=${c.lead} AND version=${c.version}`)
    if (!done.rowCount) throw conflict()
    await event(tx, c.lead, c.kind + ' · ' + c.status)
  }
  return { ok: true }
}

export async function referralPaid(tx: Tx, c: Of<'referralPaid'>) {
  const done = await tx.execute(sql`UPDATE campus.enquiries SET referral_reward='Paid',updated=now()
    WHERE id=${c.lead} AND referral_reward='Due' AND EXISTS(SELECT FROM campus.contacts WHERE lead=${c.lead})`)
  if (!done.rowCount) throw new Problem(409, 'No referral reward is due for this lead.')
  await event(tx, c.lead, 'Referral reward given')
  return { ok: true }
}

// Run by the worker. Each due sequence step is sent once.
export async function runSequences(db: DB, school: string) {
  const mailer = mailProvider(school)
  const live = (p: 'Gmail' | 'Outlook' | 'WhatsApp') => !!account(school, p)
  const [row] = (
    await db.execute(
      sql`SELECT campus.run_sequences(${school},${mailer},${live(mailer)},${live('WhatsApp')},${!staffOnly()}) AS n`,
    )
  ).rows
  return Number(row?.n ?? 0)
}

// Saved lead list filters belong to the person who saved them.
export async function manageView(tx: Tx, c: Of<'view'> | Of<'removeView'>) {
  if (c.action === 'removeView') {
    if (!(await tx.execute(sql`DELETE FROM campus.saved_views WHERE id=${c.id}`)).rowCount)
      throw missing()
    return { ok: true }
  }
  try {
    const done =
      await tx.execute(sql`INSERT INTO campus.saved_views(school_id,id,login,page,name,filters)
      VALUES(campus.school_ctx(),${c.id},campus.user_ctx(),${c.page},${c.name},${JSON.stringify(c.filters)}::jsonb)
      ON CONFLICT(school_id,id) DO NOTHING`)
    if (!done.rowCount) throw conflict()
  } catch (err) {
    if ((err as { cause?: { code?: string } }).cause?.code === '23505')
      throw new Problem(409, 'You already have a view with this name.')
    throw err
  }
  return { ok: true }
}
