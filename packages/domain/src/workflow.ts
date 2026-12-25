// A small, reusable workflow engine. State lives in PostgreSQL (migration 029); the worker routes events,
// runs due jobs and checks SLAs. Workflows register a definition and named action handlers.
// Nothing here knows about admissions. See docs/admission-onboarding.md, section 1.5.
import {
  automationLogin,
  workflowDefinition,
  type ActionRef,
  type Condition,
  type HistoryEntry,
  type HistoryKind,
  type WorkflowDefinition,
  type WorkflowState,
  type WorkflowTask,
} from '@campus/contracts'
import { sql, type DB, type Tx } from '@campus/database'
import { asStaff } from './access'
import { denied, missing, Problem } from './base'

// Automated steps run as the school's automation member, so row security and the audit log apply.
export const automation = (school: string) => ({ school, user: automationLogin })

export type Instance = {
  id: string
  workflow: string
  workflowVersion: number
  subjectId: string
  state: string
  status: string
  facts: Record<string, unknown>
  entry: number
  version: number
}
export type JobContext = {
  tx: Tx
  school: string
  instance: Instance
  definition: WorkflowDefinition
  args: Record<string, unknown>
  attempt: number
  // Raises an event for this instance. A repeated dedupe key is ignored.
  raise(kind: string, payload: Record<string, unknown>, dedupe: string): Promise<boolean>
  // Queues another job for the current state entry, now or later.
  // A job with anyState survives later state changes and decides for itself whether it is still needed.
  schedule(
    action: string,
    args: Record<string, unknown>,
    opts: { key: string; at?: Date; anyState?: boolean },
  ): Promise<void>
  note(kind: HistoryKind, summary: string, detail?: Record<string, unknown>): Promise<void>
  setFacts(facts: Record<string, unknown>): Promise<void>
}
// Returns a short summary for the history, or nothing.
export type Handler = (ctx: JobContext) => Promise<string | void>
type Hooks = { onState?: (tx: Tx, instance: Instance, to: string) => Promise<void> }

const handlers = new Map<string, Handler>()
const workflows = new Map<string, { definition: WorkflowDefinition; hooks: Hooks }>()
const cache = new Map<string, WorkflowDefinition>()

export function registerActions(actions: Record<string, Handler>) {
  for (const [name, handler] of Object.entries(actions)) handlers.set(name, handler)
}
export function registerWorkflow(definition: WorkflowDefinition, hooks: Hooks = {}) {
  workflows.set(definition.key, { definition: workflowDefinition.parse(definition), hooks })
}

const row = (r: Record<string, unknown>): Instance => ({
  id: String(r.id),
  workflow: String(r.workflow),
  workflowVersion: Number(r.workflow_version),
  subjectId: String(r.subject_id),
  state: String(r.state),
  status: String(r.status),
  facts: (r.facts ?? {}) as Record<string, unknown>,
  entry: Number(r.entry),
  version: Number(r.version),
})
const instanceColumns = sql`id,workflow,workflow_version,subject_id,state,status,facts,entry,version`

// The school's active definition, created from the registered default on first use.
export async function activeDefinition(tx: Tx, key: string) {
  const registered = workflows.get(key)
  const [current] = (
    await tx.execute(
      sql`SELECT version,definition FROM campus.workflow_definitions WHERE key=${key} AND active`,
    )
  ).rows
  if (current)
    return {
      version: Number(current.version),
      definition: current.definition as WorkflowDefinition,
    }
  if (!registered) throw new Problem(500, 'Unknown workflow ' + key)
  const d = registered.definition
  await tx.execute(sql`INSERT INTO campus.workflow_definitions(school_id,key,version,name,definition,readers,managers,actor)
    VALUES(campus.school_ctx(),${key},1,${d.name},${JSON.stringify(d)}::jsonb,${sql.param(d.readers)}::text[],${sql.param(d.managers)}::text[],campus.user_ctx())
    ON CONFLICT DO NOTHING`)
  return { version: 1, definition: d }
}
// Saves a changed definition as a new version. Running instances keep theirs.
export async function saveDefinition(tx: Tx, input: unknown) {
  const d = workflowDefinition.parse(input)
  const { version } = await activeDefinition(tx, d.key)
  await tx.execute(
    sql`UPDATE campus.workflow_definitions SET active=false WHERE key=${d.key} AND active`,
  )
  await tx.execute(sql`INSERT INTO campus.workflow_definitions(school_id,key,version,name,definition,readers,managers,actor)
    VALUES(campus.school_ctx(),${d.key},${version + 1},${d.name},${JSON.stringify(d)}::jsonb,${sql.param(d.readers)}::text[],${sql.param(d.managers)}::text[],campus.user_ctx())`)
  return { version: version + 1 }
}
async function definitionOf(tx: Tx, instance: Instance) {
  const [{ school }] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows
  const key = school + ':' + instance.workflow + ':' + instance.workflowVersion
  let d = cache.get(key)
  if (!d) {
    const [found] = (
      await tx.execute(sql`SELECT definition FROM campus.workflow_definitions
        WHERE key=${instance.workflow} AND version=${instance.workflowVersion}`)
    ).rows
    if (!found) throw new Problem(500, 'The workflow definition is missing.')
    d = found.definition as WorkflowDefinition
    cache.set(key, d)
  }
  return d
}

const read = (facts: Record<string, unknown>, path: string) =>
  path
    .split('.')
    .reduce<unknown>((value, part) => (value as Record<string, unknown>)?.[part], facts)
export function evaluate(c: Condition, facts: Record<string, unknown>): boolean {
  if ('all' in c) return c.all.every((x) => evaluate(x, facts))
  if ('any' in c) return c.any.some((x) => evaluate(x, facts))
  const v = read(facts, c.fact)
  switch (c.op) {
    case 'truthy':
      return !!v
    case 'falsy':
      return !v
    case 'eq':
      return v === c.value
    case 'ne':
      return v !== c.value
    default: {
      if (typeof v !== 'number' || typeof c.value !== 'number') return false
      return c.op === 'gt'
        ? v > c.value
        : c.op === 'gte'
          ? v >= c.value
          : c.op === 'lt'
            ? v < c.value
            : v <= c.value
    }
  }
}

export async function recordHistory(
  tx: Tx,
  instance: { id: string; state: string },
  kind: HistoryKind,
  summary: string,
  detail: Record<string, unknown> = {},
  opts: { toState?: string; actor?: string | null } = {},
) {
  await tx.execute(sql`INSERT INTO campus.workflow_history(school_id,instance_id,kind,state,to_state,actor,summary,detail)
    VALUES(campus.school_ctx(),${instance.id},${kind},${instance.state},${opts.toState ?? null},
      ${opts.actor === undefined ? sql`campus.user_ctx()` : opts.actor},${summary.slice(0, 300)},${JSON.stringify(detail)}::jsonb)`)
}

async function queue(
  tx: Tx,
  instance: Instance,
  ref: ActionRef,
  key: string,
  at?: Date,
  anyState = false,
) {
  await tx.execute(sql`INSERT INTO campus.workflow_jobs(school_id,instance_id,key,action,args,state,entry,run_at,max_attempts)
    VALUES(campus.school_ctx(),${instance.id},${key.slice(0, 120)},${ref.action},${JSON.stringify(ref.args ?? {})}::jsonb,
      ${instance.state},${anyState ? 0 : instance.entry},${at ? at.toISOString() : sql`now()`}::timestamptz,${ref.maxAttempts ?? 5})
    ON CONFLICT(school_id,instance_id,key) DO NOTHING`)
}

const statusFor = (s: WorkflowState) =>
  s.kind === 'Completed'
    ? 'Completed'
    : s.kind === 'Cancelled'
      ? 'Cancelled'
      : s.kind === 'Automatic'
        ? 'Running'
        : 'Waiting'

async function enter(tx: Tx, instance: Instance, d: WorkflowDefinition) {
  const state = d.states[instance.state]
  for (const [i, ref] of (state.onEnter ?? []).entries())
    await queue(tx, instance, ref, `${instance.state}:${instance.entry}:${i}:${ref.action}`)
  if (state.task)
    await tx.execute(sql`INSERT INTO campus.workflow_tasks(school_id,instance_id,state,entry,kind,title,roles,due)
      VALUES(campus.school_ctx(),${instance.id},${instance.state},${instance.entry},'Approval',${state.task.title},
        ${sql.param(state.task.roles)}::text[],${state.task.dueHours ? sql`now()+make_interval(secs=>${state.task.dueHours * 3600})` : null})
      ON CONFLICT DO NOTHING`)
  await workflows.get(d.key)?.hooks.onState?.(tx, instance, instance.state)
}

// Moves an instance to a state: history, timers, tasks and entry actions.
export async function moveTo(
  tx: Tx,
  instance: Instance,
  d: WorkflowDefinition,
  to: string,
  opts: {
    summary: string
    actor?: string | null
    kind?: HistoryKind
    detail?: Record<string, unknown>
  },
) {
  const state = d.states[to]
  if (!state) throw new Problem(400, 'Unknown state ' + to)
  const from = instance.state
  const status = statusFor(state)
  const terminal = status === 'Completed' || status === 'Cancelled'
  const sla = state.sla ? state.sla.hours * 3600 : null
  const [updated] = (
    await tx.execute(sql`UPDATE campus.workflow_instances SET state=${to},entry=entry+1,state_since=now(),
      sla_due=${sla === null ? null : sql`now()+make_interval(secs=>${sla})`},escalated=false,status=${status},error='',
      facts=${JSON.stringify(instance.facts)}::jsonb,completed=${terminal ? sql`now()` : null},
      version=version+1,updated=now() WHERE id=${instance.id} RETURNING ${instanceColumns}`)
  ).rows
  const next = row(updated)
  await tx.execute(sql`UPDATE campus.workflow_tasks SET status='Cancelled',closed=now(),outcome='Left the state'
    WHERE instance_id=${instance.id} AND status='Open'`)
  await tx.execute(sql`UPDATE campus.workflow_jobs SET status='Skipped',finished=now()
    WHERE instance_id=${instance.id} AND status IN ('Queued','Failed') AND entry<${next.entry}
      AND (entry<>0 OR ${terminal})`)
  await recordHistory(
    tx,
    { id: instance.id, state: from },
    opts.kind ?? 'Transition',
    opts.summary,
    opts.detail,
    {
      toState: to,
      actor: opts.actor,
    },
  )
  await enter(tx, next, d)
  Object.assign(instance, next)
  return next
}

async function lockInstance(tx: Tx, where: ReturnType<typeof sql>) {
  const [found] = (
    await tx.execute(
      sql`SELECT ${instanceColumns} FROM campus.workflow_instances WHERE ${where} FOR UPDATE`,
    )
  ).rows
  return found ? row(found) : undefined
}

type EventRow = {
  id: string
  workflow: string
  kind: string
  subject_id: string
  payload: Record<string, unknown>
  dedupe: string
  actor: string | null
}
async function route(tx: Tx, e: EventRow): Promise<string | null> {
  let instance = await lockInstance(tx, sql`workflow=${e.workflow} AND subject_id=${e.subject_id}`)
  if (!instance) {
    const registered = workflows.get(e.workflow)
    if (!registered) return 'Unknown workflow'
    const { version, definition: d } = await activeDefinition(tx, e.workflow)
    if (e.kind !== d.start) return 'No instance for this event'
    const id = e.subject_id
    const [created] = (
      await tx.execute(sql`INSERT INTO campus.workflow_instances(school_id,id,workflow,workflow_version,subject_kind,
        subject_id,state,status,facts,readers,managers,sla_due)
        VALUES(campus.school_ctx(),gen_random_uuid(),${e.workflow},${version},${d.subject},${id},${d.initial},
          ${statusFor(d.states[d.initial])},${JSON.stringify({ start: e.payload })}::jsonb,${sql.param(d.readers)}::text[],${sql.param(d.managers)}::text[],
          ${d.states[d.initial].sla ? sql`now()+make_interval(secs=>${d.states[d.initial].sla!.hours * 3600})` : null})
        RETURNING ${instanceColumns}`)
    ).rows
    instance = row(created)
    await recordHistory(
      tx,
      instance,
      'Transition',
      'Started: ' + e.kind,
      {},
      {
        toState: instance.state,
        actor: e.actor,
      },
    )
    await enter(tx, instance, d)
    return 'Started'
  }
  if (['Completed', 'Cancelled'].includes(instance.status)) {
    // Kept on the timeline so that staff see, for example, a refund after admission.
    await recordHistory(tx, instance, 'Action', `${e.kind} after the case ended`, e.payload, {
      actor: e.actor ?? null,
    })
    return 'Instance finished'
  }
  if (instance.status === 'Paused') return null
  const d = await definitionOf(tx, instance)
  const facts = { ...instance.facts, event: e.payload }
  const t = d.transitions.find(
    (x) =>
      (x.from === instance!.state || x.from === '*') &&
      x.on === e.kind &&
      (!x.when || evaluate(x.when, facts)),
  )
  if (!t) {
    await recordHistory(
      tx,
      instance,
      'Action',
      `Ignored ${e.kind} in ${instance.state}`,
      {},
      { actor: null },
    )
    return 'No transition from ' + instance.state
  }
  for (const [k, path] of Object.entries(t.facts ?? {})) instance.facts[k] = read(facts, path)
  if (t.to)
    await moveTo(tx, instance, d, t.to, {
      summary: e.kind,
      actor: e.actor ?? null,
      detail: e.payload,
    })
  else
    await tx.execute(sql`UPDATE campus.workflow_instances SET facts=${JSON.stringify(instance.facts)}::jsonb,
      updated=now() WHERE id=${instance.id}`)
  for (const [i, ref] of (t.actions ?? []).entries())
    await queue(tx, instance, ref, `${e.dedupe}:${i}:${ref.action}`)
  return t.to ? 'Moved to ' + t.to : 'Handled in ' + instance.state
}

// Claims unprocessed events and applies them. Events for paused instances wait.
export async function routeEvents(tx: Tx, limit = 20) {
  const { rows } = await tx.execute(sql`SELECT id,workflow,kind,subject_id,payload,dedupe,actor
    FROM campus.workflow_events WHERE processed IS NULL ORDER BY created,id LIMIT ${limit} FOR UPDATE SKIP LOCKED`)
  let handled = 0
  for (const e of rows as unknown as EventRow[]) {
    const outcome = await route(tx, e)
    if (outcome === null) continue
    await tx.execute(sql`UPDATE campus.workflow_events SET processed=now(),outcome=${outcome.slice(0, 200)}
      WHERE id=${e.id}`)
    handled++
  }
  return handled
}

const describe = (err: unknown) =>
  (err instanceof Problem
    ? err.message
    : 'Unexpected error' +
      ((err as { cause?: { code?: string } })?.cause?.code
        ? ' (database ' + (err as { cause: { code: string } }).cause.code + ')'
        : err instanceof Error
          ? ' (' + err.name + ')'
          : '')
  ).slice(0, 300)
// Backoff: 30 s, 2 min, 8 min, 32 min, then about two hours.
export const backoffSeconds = (attempt: number) => Math.min(30 * 4 ** (attempt - 1), 7680)

// Runs due jobs one at a time. Each job's effects and its completion commit together.
export async function runJobs(db: DB, school: string, limit = 10) {
  let ran = 0
  for (; ran < limit; ran++) {
    let claimed:
      { id: string; instance: string; attempts: number; max: number; action: string } | undefined
    try {
      const found = await asStaff(db, automation(school), async (tx) => {
        const [next] = (
          await tx.execute(sql`SELECT j.id,j.instance_id FROM campus.workflow_jobs j
            JOIN campus.workflow_instances i ON (i.school_id,i.id)=(j.school_id,j.instance_id)
            WHERE j.status='Queued' AND j.run_at<=now() AND (i.status IN ('Running','Waiting')
              OR (i.status IN ('Completed','Cancelled') AND j.entry=i.entry))
            ORDER BY j.run_at,j.created LIMIT 1`)
        ).rows
        if (!next) return false
        // The instance first, then the job, the same order as event routing.
        const instance = await lockInstance(tx, sql`id=${next.instance_id}`)
        const [job] = (
          await tx.execute(sql`SELECT id,key,action,args,entry,attempts,max_attempts FROM campus.workflow_jobs
            WHERE id=${next.id} AND status='Queued' FOR UPDATE SKIP LOCKED`)
        ).rows
        if (!instance || !job) return true
        // An ended instance still runs the steps of the state it ended in, such as closing the case.
        const ended =
          ['Completed', 'Cancelled'].includes(instance.status) &&
          Number(job.entry) === instance.entry
        if (!['Running', 'Waiting'].includes(instance.status) && !ended) return true
        if (Number(job.entry) && Number(job.entry) !== instance.entry) {
          await tx.execute(
            sql`UPDATE campus.workflow_jobs SET status='Skipped',finished=now() WHERE id=${job.id}`,
          )
          return true
        }
        claimed = {
          id: String(job.id),
          instance: instance.id,
          attempts: Number(job.attempts),
          max: Number(job.max_attempts),
          action: String(job.action),
        }
        const handler = handlers.get(String(job.action))
        if (!handler) throw new Problem(500, 'No handler for ' + job.action)
        const d = await definitionOf(tx, instance)
        const summary = await handler({
          tx,
          school,
          instance,
          definition: d,
          args: job.args as Record<string, unknown>,
          attempt: Number(job.attempts) + 1,
          raise: async (kind, payload, dedupe) => {
            const [r] = (
              await tx.execute(sql`SELECT campus.raise_workflow_event(campus.school_ctx(),${instance.workflow},${kind},
                ${instance.subjectId}::uuid,${JSON.stringify(payload)}::jsonb,${dedupe}) AS added`)
            ).rows
            return !!r.added
          },
          schedule: (action, args, opts) =>
            queue(tx, instance, { action, args }, opts.key, opts.at, opts.anyState),
          note: (kind, text, detail) => recordHistory(tx, instance, kind, text, detail),
          setFacts: async (facts) => {
            Object.assign(instance.facts, facts)
            await tx.execute(sql`UPDATE campus.workflow_instances SET facts=facts||${JSON.stringify(facts)}::jsonb
              WHERE id=${instance.id}`)
          },
        })
        await tx.execute(sql`UPDATE campus.workflow_jobs SET status='Done',attempts=attempts+1,finished=now(),last_error=''
          WHERE id=${job.id}`)
        if (summary) await recordHistory(tx, instance, 'Action', summary, { action: job.action })
        return true
      })
      if (!found) break
    } catch (err) {
      if (!claimed) throw err
      const c = claimed
      await asStaff(db, automation(school), (tx) => recordFailure(tx, c, err))
    }
  }
  return ran
}

async function recordFailure(
  tx: Tx,
  job: { id: string; instance: string; attempts: number; max: number; action: string },
  err: unknown,
) {
  const message = describe(err)
  const attempts = job.attempts + 1
  const instance = await lockInstance(tx, sql`id=${job.instance}`)
  if (!instance) return
  // A rule the data breaks, such as a lead with no mobile number, will not fix itself: a person must act.
  const permanent = err instanceof Problem && err.status < 500
  if (attempts >= job.max || permanent) {
    await tx.execute(sql`UPDATE campus.workflow_jobs SET status='Failed',attempts=${attempts},last_error=${message},
      finished=now() WHERE id=${job.id}`)
    await tx.execute(sql`UPDATE campus.workflow_instances SET status='Failed',error=${message},version=version+1,
      updated=now() WHERE id=${instance.id}`)
    await recordHistory(tx, instance, 'Error', `${job.action} failed: ${message}`, { attempts })
    const [managers] = (
      await tx.execute(sql`SELECT managers FROM campus.workflow_instances WHERE id=${instance.id}`)
    ).rows
    await tx.execute(sql`INSERT INTO campus.workflow_tasks(school_id,instance_id,state,entry,kind,title,roles)
      VALUES(campus.school_ctx(),${instance.id},${instance.state},${instance.entry},'Intervention',
        ${('Fix and retry: ' + message).slice(0, 160)},${sql.param(managers.managers as string[])}::text[])
      ON CONFLICT DO NOTHING`)
  } else {
    const wait = backoffSeconds(attempts)
    await tx.execute(sql`UPDATE campus.workflow_jobs SET attempts=${attempts},last_error=${message},
      run_at=now()+make_interval(secs=>${wait}) WHERE id=${job.id}`)
    await recordHistory(
      tx,
      instance,
      'Error',
      `${job.action} attempt ${attempts} failed: ${message}. Retrying.`,
      {
        attempts,
        retryInSeconds: wait,
      },
    )
  }
}

// Marks instances past their state's SLA as escalated once, with a task for the escalation roles.
export async function checkSla(tx: Tx) {
  const { rows } = await tx.execute(sql`SELECT ${instanceColumns} FROM campus.workflow_instances
    WHERE sla_due<now() AND NOT escalated AND status IN ('Running','Waiting') LIMIT 50 FOR UPDATE SKIP LOCKED`)
  for (const r of rows) {
    const instance = row(r)
    const d = await definitionOf(tx, instance)
    const sla = d.states[instance.state]?.sla
    await tx.execute(
      sql`UPDATE campus.workflow_instances SET escalated=true,updated=now() WHERE id=${instance.id}`,
    )
    if (!sla) continue
    await recordHistory(
      tx,
      instance,
      'Escalation',
      `Over the ${sla.hours} hour target for ${d.states[instance.state].label}`,
    )
    await tx.execute(sql`INSERT INTO campus.workflow_tasks(school_id,instance_id,state,entry,kind,title,roles)
      VALUES(campus.school_ctx(),${instance.id},${instance.state},${instance.entry},'Escalation',
        ${('Overdue: ' + d.states[instance.state].label).slice(0, 160)},${sql.param(sla.escalateTo)}::text[]) ON CONFLICT DO NOTHING`)
    if (sla.action)
      await queue(tx, instance, { action: sla.action }, `sla:${instance.state}:${instance.entry}`)
  }
  return rows.length
}

// Manual steps. The caller checks the person's role for the workflow.
export async function instanceFor(tx: Tx, workflow: string, subject: string, lock = true) {
  const found = lock
    ? await lockInstance(tx, sql`workflow=${workflow} AND subject_id=${subject}`)
    : ((
        await tx.execute(sql`SELECT ${instanceColumns} FROM campus.workflow_instances
          WHERE workflow=${workflow} AND subject_id=${subject}`)
      ).rows.map(row)[0] as Instance | undefined)
  if (!found) throw missing()
  return found
}
export async function isManager(tx: Tx, instance: Instance) {
  const [r] = (
    await tx.execute(
      sql`SELECT campus.has_role(managers) AS ok FROM campus.workflow_instances WHERE id=${instance.id}`,
    )
  ).rows
  return !!r?.ok
}
export async function requireManager(tx: Tx, instance: Instance) {
  if (!(await isManager(tx, instance))) throw denied()
}
export async function retryInstance(tx: Tx, instance: Instance) {
  if (instance.status !== 'Failed') throw new Problem(409, 'Nothing has failed on this case.')
  const d = await definitionOf(tx, instance)
  await tx.execute(sql`UPDATE campus.workflow_jobs SET status='Queued',attempts=0,run_at=now(),last_error='',finished=NULL
    WHERE instance_id=${instance.id} AND status='Failed' AND entry IN (0,${instance.entry})`)
  await tx.execute(sql`UPDATE campus.workflow_instances SET status=${statusFor(d.states[instance.state])},error='',
    version=version+1,updated=now() WHERE id=${instance.id}`)
  await tx.execute(sql`UPDATE campus.workflow_tasks SET status='Done',closed=now(),actor=campus.user_ctx(),outcome='Retried'
    WHERE instance_id=${instance.id} AND kind='Intervention' AND status='Open'`)
  await recordHistory(tx, instance, 'Manual', 'Retried the failed step')
}
export async function pauseInstance(tx: Tx, instance: Instance, paused: boolean) {
  if (['Completed', 'Cancelled'].includes(instance.status))
    throw new Problem(409, 'This case has ended.')
  if (paused === (instance.status === 'Paused'))
    throw new Problem(409, paused ? 'This case is already paused.' : 'This case is not paused.')
  const d = await definitionOf(tx, instance)
  // Jobs wait while paused, and timers that fell due run on resume.
  await tx.execute(sql`UPDATE campus.workflow_instances SET status=${paused ? 'Paused' : statusFor(d.states[instance.state])},
    version=version+1,updated=now() WHERE id=${instance.id}`)
  await recordHistory(tx, instance, 'Manual', paused ? 'Paused' : 'Resumed')
}
export async function moveManually(tx: Tx, instance: Instance, to: string, reason: string) {
  const d = await definitionOf(tx, instance)
  if (!d.states[to]) throw new Problem(400, 'Unknown state.')
  if (['Completed', 'Cancelled'].includes(instance.status))
    throw new Problem(409, 'This case has ended.')
  await moveTo(tx, instance, d, to, { summary: 'Moved by staff: ' + reason, kind: 'Manual' })
}

export async function workflowTimeline(tx: Tx, instance: Instance): Promise<HistoryEntry[]> {
  const { rows } =
    await tx.execute(sql`SELECT h.id::int,h.at::text,h.kind,h.state,h.to_state AS "toState",h.actor,
    m.display_name AS "actorName",h.summary,h.detail FROM campus.workflow_history h
    LEFT JOIN campus.memberships m ON (m.school_id,m.user_id)=(h.school_id,h.actor)
    WHERE h.instance_id=${instance.id} ORDER BY h.id`)
  return rows as unknown as HistoryEntry[]
}
export async function workflowTasks(tx: Tx, instance: Instance): Promise<WorkflowTask[]> {
  const { rows } = await tx.execute(sql`SELECT id,state,kind,title,roles,due::text,status,outcome
    FROM campus.workflow_tasks WHERE instance_id=${instance.id} ORDER BY created`)
  return rows as unknown as WorkflowTask[]
}

// Runs the engine for a school: route events, run due jobs, then check SLAs once a minute.
// A finished step often raises the next event, so it goes on until nothing is left. The limit keeps
// one busy school from holding up the others.
const slaChecked = new Map<string, number>()
export async function runWorkflows(db: DB, school: string, rounds = 8) {
  let done = 0
  for (let i = 0; i < rounds; i++) {
    const routed = await asStaff(db, automation(school), (tx) => routeEvents(tx))
    const ran = await runJobs(db, school)
    if (!routed && !ran) break
    done += routed + ran
  }
  if (Date.now() - (slaChecked.get(school) ?? 0) > 60000) {
    await asStaff(db, automation(school), (tx) => checkSla(tx))
    slaChecked.set(school, Date.now())
  }
  return done
}
