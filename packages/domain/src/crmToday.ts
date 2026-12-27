import { crmTodayQuery, dueKinds, type CrmToday, type WorkItem } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { member, requireAccess } from './base'
import { waitingWork } from './leadLists'

const shown = 100

// A person's day in the CRM, for its home page. Everything late or due today is in one list, whatever it is.
export async function crmToday(tx: Tx, input: unknown): Promise<CrmToday> {
  await requireAccess(tx, 'crmRead')
  const { permissions: p } = await member(tx)
  const everyone = p.crmAdmin || p.profiles.includes('CRM Manager')
  const { scope } = crmTodayQuery.parse(input)
  // Someone who only reads has no work of their own.
  const mine = p.crmWrite && !(everyone && scope === 'all')
  const owned = (column: ReturnType<typeof sql>) =>
    mine ? sql`${column}=campus.user_ctx()` : sql`true`
  const today = sql`campus.school_day()`
  const endOf = (date: ReturnType<typeof sql>) =>
    sql`((${date}+1)::timestamp AT TIME ZONE 'Asia/Kolkata')`
  // Row security hides other people's contacts from a CRM User, so work about a lead goes through the contact.
  const lead = sql`campus.enquiries e JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)`
  const open = sql`e.stage NOT IN ('Admitted','Lost')`
  const [{ work }] = (
    await tx.execute(sql`WITH work AS MATERIALIZED (
      SELECT 'Request' AS kind,r.id,NULL::uuid AS lead,r.subject AS title,r.guardian||', parent of '||r.student AS about,
        r.grade,r."ownerName" AS owner,r.due AS at,NULL::date AS day,r.due<=now() AS late
      FROM campus.support_requests('Open','',${mine},1000,0) r WHERE r.due<${endOf(today)}
      UNION ALL
      SELECT 'First reply',e.id,e.id,e.student,e.guardian,e.grade,c.owner,c.deadline,NULL,c.deadline<=now()
      FROM ${lead} WHERE ${open} AND c.responded IS NULL AND c.deadline<${endOf(today)} AND ${owned(sql`c.owner`)}
      UNION ALL
      SELECT 'Follow-up',e.id,e.id,e.student,e.guardian,e.grade,c.owner,${endOf(sql`e.follow_up`)},e.follow_up,e.follow_up<${today}
      FROM ${lead} WHERE ${open} AND e.follow_up<=${today} AND ${owned(sql`c.owner`)}
      UNION ALL
      SELECT 'Task',t.id,t.lead,t.title,coalesce(e.student,''),e.grade,t.owner,${endOf(sql`t.due`)},t.due,t.due<${today}
      FROM campus.tasks t LEFT JOIN (${lead}) ON (e.school_id,e.id)=(t.school_id,t.lead)
      WHERE NOT t.done AND t.due<=${today} AND ${owned(sql`t.owner`)}
    ) SELECT jsonb_build_object(
      'counts',(SELECT coalesce(jsonb_agg(x),'[]') FROM (SELECT kind,late,count(*)::int AS n FROM work GROUP BY 1,2) x),
      'first',(SELECT coalesce(jsonb_agg(x ORDER BY x.at,x.kind,x.id),'[]') FROM (
        SELECT w.kind,w.id,w.lead,w.title,w.about,w.grade,coalesce(d.name,w.owner) AS owner,w.at,w.day,w.late FROM work w
        LEFT JOIN campus.directory() d ON d.login=w.owner ORDER BY w.at,w.kind,w.id LIMIT ${shown}) x)) AS work`)
  ).rows as { work: { counts: { kind: string; late: boolean; n: number }[]; first: WorkItem[] } }[]
  const tally = (late: boolean) =>
    Object.fromEntries(
      dueKinds.map((kind) => [
        kind,
        work.counts.find((x) => x.kind === kind && x.late === late)?.n ?? 0,
      ]),
    ) as CrmToday['due']
  const day = (column: ReturnType<typeof sql>) =>
    sql`${column}>=(${today}::timestamp AT TIME ZONE 'Asia/Kolkata') AND ${column}<${endOf(today)}`
  const schedule = (
    await tx.execute(sql`SELECT v.id,v.kind,v.starts,e.student AS about,e.grade,e.id AS lead,coalesce(d.name,v.host) AS who,
        v.status<>'Scheduled' AS done
      FROM campus.visits v JOIN (${lead}) ON (e.school_id,e.id)=(v.school_id,v.lead)
      LEFT JOIN campus.directory() d ON d.login=v.host
      WHERE v.status<>'Cancelled' AND ${day(sql`v.starts`)} AND ${owned(sql`v.host`)}
      UNION ALL
      SELECT s.id,CASE s.kind WHEN 'Test' THEN 'Entrance test' ELSE s.kind END,s.starts,
        count(*)||CASE WHEN count(*)=1 THEN ' family' ELSE ' families' END,NULL,NULL,s.place,false
      FROM campus.admission_slots s JOIN campus.applications a ON (a.school_id,a.slot_id)=(s.school_id,s.id)
      WHERE a.status='Interview' AND ${day(sql`s.starts`)} GROUP BY s.school_id,s.id
      ORDER BY starts,id LIMIT 50`)
  ).rows as unknown as CrmToday['schedule']
  const { emails } = await waitingWork(tx)
  const [{ senders }] = (
    await tx.execute(sql`SELECT count(*)::int AS senders FROM campus.unknown_mail
      WHERE seen IS NULL AND status='New'`)
  ).rows as { senders: number }[]
  const [support] = p.crmWrite
    ? (await tx.execute(sql`SELECT open,overdue,today FROM campus.support_counts(${mine})`)).rows
    : []
  const [{ now }] = (await tx.execute(sql`SELECT ${today}::text AS now`)).rows
  return {
    today: String(now),
    scope: mine ? 'mine' : 'all',
    everyone,
    inbox: { leads: emails - senders, senders },
    ...(support && { support: support as CrmToday['support'] }),
    due: tally(false),
    late: tally(true),
    first: work.first,
    schedule,
  }
}
