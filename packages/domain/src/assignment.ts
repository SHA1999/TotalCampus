import { sql, type Tx } from '@campus/database'
import { automationLogin, sources, stages, type Command } from '@campus/contracts'
import { event, invalid, missing, denied, Problem } from './base'
import { conflict } from './conflict'

type RuleCommand = Extract<
  Command,
  { action: 'rule' | 'removeRule' | 'stageTask' | 'removeStageTask' }
>
const known = (list: readonly string[], values: string[]) => values.every((v) => list.includes(v))
const textArray = (values: readonly (string | number)[], type: 'text' | 'int') =>
  type === 'int' ? sql`${sql.param(values)}::int[]` : sql`${sql.param(values)}::text[]`

// Each pool member and the fallback must be able to work leads.
async function checkPool(tx: Tx, logins: string[]) {
  const { rows } = await tx.execute(
    sql`SELECT login FROM campus.directory() WHERE active AND role<>'Viewer' AND login<>${automationLogin} AND login=ANY(${textArray(logins, 'text')})`,
  )
  const found = new Set(rows.map((r) => String(r.login)))
  const absent = logins.filter((l) => !found.has(l))
  if (absent.length) throw invalid('Choose active counsellors for the rule: ' + absent.join(', '))
}

export async function manageRules(tx: Tx, c: RuleCommand) {
  switch (c.action) {
    case 'rule': {
      if (!known(sources, c.sources)) throw invalid('Unknown lead source.')
      if (c.gradeTo < c.gradeFrom) throw invalid('The last class must not be before the first.')
      if (c.hourTo <= c.hourFrom) throw invalid('The end hour must be after the start hour.')
      const pool = [...new Set(c.pool)]
      await checkPool(tx, c.fallback ? [...pool, c.fallback] : pool)
      const values = sql`${c.name},${c.priority},${c.active},${textArray(c.sources, 'text')},${c.gradeFrom},${c.gradeTo},
        ${c.campaign},${textArray([...new Set(c.days)].sort(), 'int')},${c.hourFrom},${c.hourTo},${c.method},
        ${textArray(pool, 'text')},${c.cap},${c.hours},${c.fallback},${c.escalation}`
      if (c.version === 0) {
        const done =
          await tx.execute(sql`INSERT INTO campus.assignment_rules(school_id,id,name,priority,active,sources,
          grade_from,grade_to,campaign,days,hour_from,hour_to,method,pool,cap,hours,fallback,escalation)
          VALUES(campus.school_ctx(),${c.id},${values}) ON CONFLICT DO NOTHING`)
        if (!done.rowCount) throw conflict()
      } else {
        const done =
          await tx.execute(sql`UPDATE campus.assignment_rules SET (name,priority,active,sources,grade_from,
          grade_to,campaign,days,hour_from,hour_to,method,pool,cap,hours,fallback,escalation)=(${values}),
          last_assigned=CASE WHEN last_assigned=ANY(${textArray(pool, 'text')}) THEN last_assigned END,
          version=version+1 WHERE id=${c.id} AND version=${c.version}`)
        if (!done.rowCount) throw conflict()
      }
      return { id: c.id }
    }
    case 'removeRule':
      if (!(await tx.execute(sql`DELETE FROM campus.assignment_rules WHERE id=${c.id}`)).rowCount)
        throw missing()
      break
    case 'stageTask': {
      if (!known(stages, [c.stage])) throw invalid('Unknown stage.')
      if (!known(sources, c.sources)) throw invalid('Unknown lead source.')
      const values = sql`${c.stage},${c.title},${textArray(c.sources, 'text')},${c.priority},${c.dueDays},${c.active}`
      const done =
        c.version === 0
          ? await tx.execute(sql`INSERT INTO campus.stage_tasks(school_id,id,stage,title,sources,priority,due_days,active)
            VALUES(campus.school_ctx(),${c.id},${values}) ON CONFLICT DO NOTHING`)
          : await tx.execute(sql`UPDATE campus.stage_tasks SET (stage,title,sources,priority,due_days,active)=(${values}),
            version=version+1 WHERE id=${c.id} AND version=${c.version}`)
      if (!done.rowCount) throw conflict()
      return { id: c.id }
    }
    case 'removeStageTask':
      if (!(await tx.execute(sql`DELETE FROM campus.stage_tasks WHERE id=${c.id}`)).rowCount)
        throw missing()
      break
  }
  return { ok: true }
}

export async function setAway(
  tx: Tx,
  c: Extract<Command, { action: 'away' }>,
  me: { login: string; manager: boolean },
) {
  if (c.login !== me.login && !me.manager) throw denied()
  try {
    await tx.execute(sql`SELECT campus.set_away(${c.login},${c.until}::date)`)
  } catch (err) {
    const code = (err as { cause?: { code?: string } }).cause?.code
    if (code === 'P0003') throw missing()
    if (code === '42501') throw denied()
    throw err
  }
  return { ok: true }
}

// Records a change of owner. Open tasks the previous owner held for the lead move with it.
export async function changeOwner(
  tx: Tx,
  lead: string,
  owner: string,
  reason: 'Manual' | 'Escalation' | 'Redistribution' | 'Merge',
  note = '',
) {
  const [contact] = (
    await tx.execute(sql`SELECT owner FROM campus.contacts WHERE lead=${lead} FOR UPDATE`)
  ).rows
  if (!contact) throw missing()
  const previous = String(contact.owner)
  if (previous === owner) return false
  const [{ opens }] = (await tx.execute(sql`SELECT campus.opens_lead(${owner},${lead}) AS opens`))
    .rows
  if (!opens) throw new Problem(409, `${owner} does not work at the branch of this lead.`)
  await tx.execute(
    sql`UPDATE campus.contacts SET owner=${owner},revision=revision+1 WHERE lead=${lead}`,
  )
  await tx.execute(
    sql`UPDATE campus.tasks SET owner=${owner} WHERE lead=${lead} AND owner=${previous} AND NOT done`,
  )
  await tx.execute(sql`INSERT INTO campus.assignment_log(school_id,lead,owner,previous,reason,note,actor)
    VALUES(campus.school_ctx(),${lead},${owner},${previous},${reason},${note},campus.user_ctx())`)
  await event(tx, lead, 'Owner changed to ' + owner + (note ? ' · ' + note : ''))
  return true
}

export async function reassign(tx: Tx, c: Extract<Command, { action: 'reassign' }>) {
  const leads = [...new Set(c.leads.map((l) => l.toLowerCase()))]
  let moved = 0
  for (const lead of leads) {
    const [row] = (
      await tx.execute(sql`SELECT stage FROM campus.enquiries WHERE id=${lead}
        AND EXISTS(SELECT FROM campus.contacts WHERE lead=${lead})`)
    ).rows
    if (!row) throw missing()
    if (c.from) {
      // The owner on this person's screen. Someone else may have changed it since.
      const [now] = (
        await tx.execute(sql`SELECT owner FROM campus.contacts WHERE lead=${lead} FOR UPDATE`)
      ).rows
      if (now && now.owner !== c.from && now.owner !== c.owner) {
        const [who] = (
          await tx.execute(sql`SELECT name FROM campus.directory() WHERE login=${now.owner}`)
        ).rows
        throw new Problem(
          409,
          `Someone else has just given this lead to ${who?.name ?? now.owner}. Save again to change it anyway.`,
        )
      }
    }
    if (await changeOwner(tx, lead, c.owner, 'Manual', c.note)) moved++
  }
  if (!moved && leads.length === 1) throw new Problem(409, 'This lead already has that owner.')
  return { moved }
}
