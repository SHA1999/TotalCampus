import { sql, type Tx } from '@campus/database'
import {
  dealStages,
  leadOptionQuery,
  leadQuery,
  recordQuery,
  twinQuery,
  type CRMRecords,
  type LeadOption,
  type LeadPage,
  type LeadSummary,
  type LeadTwin,
  type Stage,
} from '@campus/contracts'
import { member, requireAccess } from './base'
import { byAutomation } from './history'
import { findTwin } from './admissions'

type SQL = ReturnType<typeof sql>
type Rows = Record<string, unknown>[]

// Row security hides other people's contacts from a CRM User, but not the leads themselves.
// So every query either joins the contact or uses "own", which is quicker for counting a whole school.
const leads = sql`campus.enquiries e JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)`
const own = sql`(NOT (SELECT campus.own_contacts_only()) OR EXISTS(SELECT FROM campus.contacts k WHERE (k.school_id,k.lead)=(e.school_id,e.id)))`
const leadColumns = sql`e.profile,e.id,e.student,e.guardian,e.phone,c.email,c.revision AS "contactRevision",e.grade,e.source,
  e.branch_id AS "branchId",e.follow_up::text AS "followUp",e.note,e.stage,
  EXISTS(SELECT FROM campus.deals w WHERE (w.school_id,w.lead)=(e.school_id,e.id) AND w.stage='Won') AS won,
  EXISTS(SELECT FROM campus.onboardings o WHERE (o.school_id,o.lead_id)=(e.school_id,e.id)
    AND o.state NOT IN ('Completed','Cancelled','Rejected')) AS "caseOpen",e.lost_reason AS "lostReason",e.utm_source AS "utmSource",
  e.utm_medium AS "utmMedium",e.referred_by AS "referredBy",e.referral_reward AS "referralReward",e.version,e.created,e.updated`
const callColumns = sql`i.id,i.lead,i.actor,i.channel,i.direction,i.provider,i.destination,i.subject,i.body,i.status,i.detail,i.seen IS NOT NULL AS seen,i.seconds,i.created`
const today = sql`(now() AT TIME ZONE 'Asia/Kolkata')::date`
const values = (column: SQL) =>
  sql`(SELECT string_agg(v,' ') FROM jsonb_each_text(${column}) x(k,v))`
const ids = (list: string[]) => sql`${sql.param(list)}::uuid[]`

function matches(q: string, columns: SQL[]) {
  return q
    ? sql`strpos(lower(concat_ws(' ',${sql.join(columns, sql`,`)})),${q.toLowerCase()})>0`
    : sql`true`
}
const all = (conditions: (SQL | false | undefined | '' | 0)[]) => {
  const used = conditions.filter((x): x is SQL => !!x)
  return used.length ? sql.join(used, sql` AND `) : sql`true`
}

export async function listLeads(tx: Tx, input: unknown): Promise<LeadPage> {
  await requireAccess(tx, 'crmRead')
  const f = leadQuery.parse(input)
  const follow = f.section === 'Follow-ups'
  const where = all([
    f.stage && sql`e.stage=${f.stage}`,
    f.grade === 0 ? sql`e.grade IS NULL` : f.grade && sql`e.grade=${f.grade}`,
    f.source && sql`e.source=${f.source}`,
    f.branch === 'none' ? sql`e.branch_id IS NULL` : f.branch && sql`e.branch_id=${f.branch}`,
    f.owner && sql`c.owner=${f.owner}`,
    follow && sql`e.follow_up IS NOT NULL AND e.stage<>'Admitted'`,
    f.won && sql`e.stage<>'Admitted' AND e.id IN (SELECT lead FROM campus.deals WHERE stage='Won')`,
    f.q &&
      matches(f.q, [
        sql`e.student`,
        sql`e.guardian`,
        sql`e.phone`,
        sql`e.source`,
        sql`c.email`,
        values(sql`e.profile`),
      ]),
  ])
  const counts = (
    await tx.execute(
      sql`SELECT e.stage,count(*)::int AS count FROM ${f.q || f.owner ? leads : sql`campus.enquiries e`}
        WHERE ${where} AND ${own} GROUP BY e.stage`,
    )
  ).rows
  const total = counts.reduce((sum, row) => sum + Number(row.count), 0)
  if (f.board) {
    const rows: Rows = []
    // One indexed read per stage. Ranking every lead to find the first few would read them all.
    for (const { stage } of counts)
      rows.push(
        ...(
          await tx.execute(sql`SELECT ${leadColumns} FROM ${leads} WHERE ${where} AND e.stage=${stage}
            ORDER BY e.updated DESC,e.id LIMIT ${f.size}`)
        ).rows,
      )
    return {
      rows: rows as LeadPage['rows'],
      total,
      lanes: Object.fromEntries(counts.map((row) => [row.stage, row.count])),
    }
  }
  const { rows } = await tx.execute(sql`SELECT ${leadColumns} FROM ${leads} WHERE ${where}
    ORDER BY ${follow ? sql`e.follow_up,e.id` : sql`e.updated DESC,e.id`} LIMIT ${f.size} OFFSET ${f.page * f.size}`)
  return { rows: rows as LeadPage['rows'], total }
}

export async function leadSummary(tx: Tx): Promise<LeadSummary> {
  await requireAccess(tx, 'crmRead')
  const total = { count: 0, days: Array<number>(16).fill(0) }
  const byStage: LeadSummary['stages'] = {}
  const counts = await tx.execute(
    sql`SELECT stage,count(*)::int AS count FROM campus.enquiries e WHERE ${own} GROUP BY stage`,
  )
  for (const row of counts.rows) {
    byStage[row.stage as Stage] = { count: Number(row.count), days: Array<number>(16).fill(0) }
    total.count += Number(row.count)
  }
  // Only the last days need their dates worked out.
  const recent =
    await tx.execute(sql`SELECT stage,${today}-(created AT TIME ZONE 'Asia/Kolkata')::date AS age,count(*)::int AS count
    FROM campus.enquiries e WHERE created>now()-interval '17 days' AND ${own} GROUP BY 1,2`)
  for (const row of recent.rows) {
    const day = 15 - Number(row.age)
    if (day < 0 || day > 15) continue
    byStage[row.stage as Stage]!.days[day] += Number(row.count)
    total.days[day] += Number(row.count)
  }
  const [{ ready }] = (
    await tx.execute(sql`SELECT count(*)::int AS ready FROM campus.enquiries e
      WHERE ${own} AND e.stage<>'Admitted' AND e.id IN (SELECT lead FROM campus.deals WHERE stage='Won')`)
  ).rows
  return { total, stages: byStage, ready: Number(ready) }
}

// Leads to choose from in a form, best match first.
export async function leadOptions(tx: Tx, input: unknown): Promise<LeadOption[]> {
  await requireAccess(tx, 'crmRead')
  const f = leadOptionQuery.parse(input)
  const { rows } = await tx.execute(sql`SELECT e.id,e.student,e.guardian,e.grade FROM ${leads}
    WHERE ${all([
      f.id && sql`e.id=${f.id}`,
      f.free &&
        sql`e.stage<>'Admitted' AND NOT EXISTS(SELECT FROM campus.deals d WHERE (d.school_id,d.lead)=(e.school_id,e.id))`,
      f.q && matches(f.q, [sql`e.student`, sql`e.guardian`, sql`e.phone`, sql`c.email`]),
    ])}
    ORDER BY ${f.q ? sql`strpos(lower(e.student),${f.q.toLowerCase()})<>1,` : sql``}e.updated DESC,e.id LIMIT 20`)
  return rows as LeadOption[]
}

// An open lead for the same child, so a second one is not added by mistake.
export async function leadTwin(tx: Tx, input: unknown): Promise<{ twin: LeadTwin | null }> {
  await requireAccess(tx, 'crmRead')
  const f = twinQuery.parse(input)
  if (!f.phone && !f.email) return { twin: null }
  return { twin: (await findTwin(tx, f)) ?? null }
}

const empty = (view: CRMRecords['view']): CRMRecords => ({
  view,
  ids: [],
  total: 0,
  counts: {},
  amounts: {},
  enquiries: [],
  contacts: [],
  deals: [],
  tasks: [],
  log: [],
  media: [],
  visits: [],
  runs: [],
  assignments: [],
  duplicates: [],
})

// One CRM screen: a page of its rows and the records those rows name.
export async function crmRecords(tx: Tx, input: unknown): Promise<CRMRecords> {
  await requireAccess(tx, 'crmRead')
  const staff = await member(tx)
  const f = recordQuery.parse(input)
  const get = async (query: SQL) => (await tx.execute(query)).rows as Rows
  const out = empty(f.view)
  const limit = sql`LIMIT ${f.size} OFFSET ${f.page * f.size}`
  const count = async (from: SQL, where: SQL) => {
    out.total = Number((await get(sql`SELECT count(*)::int AS n FROM ${from} WHERE ${where}`))[0].n)
  }
  const show = (rows: Rows) => {
    out.ids = rows.map((row) => String(row.id))
    return rows as never[]
  }
  const named = new Set<string>()
  const contacts = new Set<string>()
  const files = async (where: SQL) =>
    staff.role === 'Viewer'
      ? []
      : ((await get(sql`SELECT id,lead,call_id,filename,kind,bytes,created,expires FROM campus.media
          WHERE ${where} AND (expires IS NULL OR expires>now()) ORDER BY created DESC`)) as never[])

  if (f.view === 'leads' && f.leads) {
    const list = ids(f.leads)
    f.leads.forEach((id) => {
      named.add(id)
      contacts.add(id)
    })
    out.total = f.leads.length
    out.ids = f.leads
    out.deals =
      (await get(sql`SELECT id,lead,title,amount::float8,stage,probability,due::text,reason,revision
      FROM campus.deals WHERE lead=ANY(${list}) ORDER BY due,id`)) as never[]
    out.tasks = (await get(sql`SELECT id,lead,title,owner,priority,due::text,done,revision
      FROM campus.tasks WHERE lead=ANY(${list}) ORDER BY done,due,id LIMIT 2000`)) as never[]
    out.log =
      (await get(sql`SELECT ${callColumns},r.link_until>now() AS "applyLink",r.opened AS "linkOpened" FROM campus.interactions i
      LEFT JOIN campus.enquiry_replies r ON (r.school_id,r.id)=(i.school_id,i.id)
      WHERE i.lead=ANY(${list}) ORDER BY i.created DESC LIMIT 2000`)) as never[]
    out.media = await files(sql`lead=ANY(${list})`)
    out.visits = (await get(sql`SELECT id,version,lead,kind,starts,host,status,note
      FROM campus.visits WHERE lead=ANY(${list}) ORDER BY starts DESC LIMIT 2000`)) as never[]
    out.runs = (await get(sql`SELECT id,sequence_id AS sequence,lead,step,due,status,reason
      FROM campus.sequence_runs WHERE lead=ANY(${list}) ORDER BY started DESC LIMIT 2000`)) as never[]
    out.assignments =
      (await get(sql`SELECT l.id,l.lead,l.owner,l.previous,r.name AS rule,l.reason,l.note,l.actor,l.created
      FROM campus.assignment_log l LEFT JOIN campus.assignment_rules r ON r.id=l.rule_id
      WHERE l.lead=ANY(${list}) ORDER BY l.created DESC,l.id LIMIT 2000`)) as never[]
  }

  if (f.view === 'people') {
    const from = sql`campus.contacts c LEFT JOIN campus.enquiries e ON (e.school_id,e.id)=(c.school_id,c.lead)`
    const where = all([
      f.owner && sql`c.owner=${f.owner}`,
      f.q &&
        matches(f.q, [
          sql`c.name`,
          sql`c.phone`,
          sql`c.email`,
          sql`e.student`,
          values(sql`c.fields`),
        ]),
    ])
    await count(from, where)
    out.contacts = show(
      await get(
        sql`SELECT c.*,c.sms_opted AS "smsOpted" FROM ${from} WHERE ${where} ORDER BY c.name,c.id ${limit}`,
      ),
    )
    out.contacts.forEach((c) => c.lead && named.add(c.lead))
  }

  if (f.view === 'organisations')
    for (const row of await get(
      sql`SELECT org,count(*)::int AS n FROM campus.contacts WHERE org IS NOT NULL GROUP BY org`,
    ))
      out.counts[String(row.org)] = Number(row.n)

  if (f.view === 'duplicates') {
    const pairs = (
      school: SQL,
      reason: string,
    ) => sql`SELECT a.id AS lead,b.id AS match,${reason}::text AS reason,a.created
      FROM campus.enquiries a JOIN campus.contacts ca ON (ca.school_id,ca.lead)=(a.school_id,a.id)
      JOIN campus.enquiries b ON b.school_id=a.school_id AND b.id>a.id AND lower(b.student)=lower(a.student)
      JOIN campus.contacts cb ON (cb.school_id,cb.lead)=(b.school_id,b.id)
      WHERE a.stage<>'Lost' AND b.stage<>'Lost' AND NOT (a.stage='Admitted' AND b.stage='Admitted') AND ${school}
        AND ${matches(f.q, [sql`a.student`, sql`b.student`])}`
    out.duplicates = (
      await get(sql`SELECT DISTINCT ON (created,lead,match) lead,match,reason FROM (
        ${pairs(sql`a.phone<>'' AND a.phone=b.phone`, 'Same mobile number and student name')}
        UNION ALL
        ${pairs(sql`ca.email<>'' AND lower(ca.email)=lower(cb.email)`, 'Same email and student name')}
      ) p ORDER BY created DESC,lead,match,reason DESC LIMIT 200`)
    ).map((row) => {
      for (const id of [String(row.lead), String(row.match)]) {
        named.add(id)
        contacts.add(id)
      }
      return row as never
    })
    out.total = out.duplicates.length
  }

  if (f.view === 'deals') {
    const from = sql`campus.deals d JOIN ${leads} ON (e.school_id,e.id)=(d.school_id,d.lead)`
    const where = all([
      f.owner && sql`c.owner=${f.owner}`,
      f.q && matches(f.q, [sql`d.title`, sql`e.student`]),
    ])
    for (const row of await get(
      sql`SELECT d.stage,count(*)::int AS n,sum(d.amount)::float8 AS amount FROM ${from} WHERE ${where} GROUP BY d.stage`,
    )) {
      out.counts[String(row.stage)] = Number(row.n)
      out.amounts[String(row.stage)] = Number(row.amount)
      out.total += Number(row.n)
    }
    const rows: Rows = []
    for (const stage of dealStages)
      if (out.counts[stage])
        rows.push(
          ...(await get(sql`SELECT d.id,d.lead,d.title,d.amount::float8,d.stage,d.probability,d.due::text,d.reason,d.revision
            FROM ${from} WHERE ${where} AND d.stage=${stage} ORDER BY d.due,d.id LIMIT ${f.size}`)),
        )
    out.deals = show(rows)
    out.deals.forEach((d) => named.add(d.lead))
  }

  if (f.view === 'tasks') {
    const from = sql`campus.tasks t LEFT JOIN campus.enquiries e ON (e.school_id,e.id)=(t.school_id,t.lead)`
    const tabs: Record<string, SQL> = {
      Open: sql`NOT t.done`,
      Today: sql`NOT t.done AND t.due=${today}`,
      Overdue: sql`NOT t.done AND t.due<${today}`,
      Completed: sql`t.done`,
    }
    const owners = f.q
      ? (
          await get(
            sql`SELECT login FROM campus.directory() WHERE strpos(lower(name),${f.q.toLowerCase()})>0`,
          )
        ).map((row) => String(row.login))
      : []
    const where = all([
      tabs[f.tab],
      f.owner && sql`t.owner=${f.owner}`,
      f.q &&
        sql`(${matches(f.q, [sql`t.title`, sql`e.student`])} OR t.owner=ANY(${sql.param(owners)}::text[]))`,
    ])
    await count(from, where)
    // How much waits behind each tab, for the owner and search in use.
    const some = all([
      f.owner && sql`t.owner=${f.owner}`,
      f.q &&
        sql`(${matches(f.q, [sql`t.title`, sql`e.student`])} OR t.owner=ANY(${sql.param(owners)}::text[]))`,
    ])
    const [n] = await get(sql`SELECT count(*) FILTER(WHERE ${tabs.Open})::int AS "Open",
      count(*) FILTER(WHERE ${tabs.Today})::int AS "Today",
      count(*) FILTER(WHERE ${tabs.Overdue})::int AS "Overdue" FROM ${from} WHERE ${some}`)
    out.counts = n as Record<string, number>
    out.tasks = show(
      await get(sql`SELECT t.id,t.lead,t.title,t.owner,t.priority,t.due::text,t.done,t.revision FROM ${from}
        WHERE ${where} ORDER BY t.done,t.due,t.id ${limit}`),
    )
    out.tasks.forEach((t) => t.lead && named.add(t.lead))
  }

  if (f.view === 'calls') {
    const from = f.q
      ? sql`campus.interactions i JOIN campus.enquiries e ON (e.school_id,e.id)=(i.school_id,i.lead)`
      : sql`campus.interactions i`
    const where = all([
      sql`i.channel='Call'`,
      (f.tab === 'Inbound' || f.tab === 'Outbound') && sql`i.direction=${f.tab}`,
      f.tab === 'Missed' && sql`i.status='Missed'`,
      f.tab === 'Recordings' &&
        sql`EXISTS(SELECT FROM campus.media r WHERE (r.school_id,r.call_id)=(i.school_id,i.id)
          AND (r.expires IS NULL OR r.expires>now()))`,
      f.q && matches(f.q, [sql`e.student`, sql`i.provider`, sql`i.destination`]),
    ])
    await count(from, where)
    out.log = show(
      await get(
        sql`SELECT ${callColumns} FROM ${from} WHERE ${where} ORDER BY i.created DESC,i.id ${limit}`,
      ),
    )
    out.log.forEach((i) => {
      named.add(i.lead)
      contacts.add(i.lead)
    })
    if (out.ids.length) out.media = await files(sql`call_id=ANY(${ids(out.ids)})`)
  }

  if (f.view === 'inbox') {
    const [totals] =
      await get(sql`SELECT (SELECT count(*)::int FROM campus.enquiries e WHERE ${own}) AS leads,
      (SELECT count(*)::int FROM campus.contacts c JOIN campus.enquiries e ON (e.school_id,e.id)=(c.school_id,c.lead)
        WHERE c.responded IS NULL AND c.deadline<now() AND e.stage NOT IN ('Admitted','Lost')) AS overdue`)
    out.counts = { leads: Number(totals.leads), overdue: Number(totals.overdue) }
    out.total = out.counts.leads
    const needed = (f.page + 1) * f.size
    const read = async (source: SQL) => {
      const from = sql`${leads} LEFT JOIN (SELECT DISTINCT ON (i.lead) i.* FROM ${source} i ORDER BY i.lead,i.created DESC) i
        ON i.lead=e.id`
      const where = matches(f.q, [
        sql`e.student`,
        sql`e.guardian`,
        sql`e.phone`,
        sql`c.email`,
        sql`i.body`,
      ])
      if (f.q) await count(from, where)
      return get(sql`SELECT e.id AS "enquiryId",${callColumns} FROM ${from} WHERE ${where}
        ORDER BY i.created DESC NULLS LAST,e.updated DESC,e.id ${limit}`)
    }
    let rows: Rows = []
    if (!f.q) {
      // The newest messages usually name enough leads to fill the page without reading the rest.
      rows =
        await get(sql`WITH recent AS MATERIALIZED (SELECT * FROM campus.interactions ORDER BY created DESC LIMIT ${needed * 20}),
          latest AS (SELECT DISTINCT ON (lead) * FROM recent ORDER BY lead,created DESC)
        SELECT i.lead AS "enquiryId",${callColumns} FROM latest i ORDER BY i.created DESC,i.lead ${limit}`)
    }
    if (rows.length < f.size) rows = await read(sql`campus.interactions`)
    out.ids = rows.map((row) => String(row.enquiryId))
    out.ids.forEach((id) => {
      named.add(id)
      contacts.add(id)
    })
    out.log = rows.flatMap(({ enquiryId, ...item }) =>
      enquiryId && item.id ? [item as never] : [],
    )
  }

  if (f.view === 'settings') {
    for (const row of await get(
      sql`SELECT sequence_id AS id,count(*)::int AS n FROM campus.sequence_runs WHERE status='Active' GROUP BY 1`,
    ))
      out.counts[String(row.id)] = Number(row.n)
    for (const row of await get(sql`SELECT g.id,n.n FROM campus.campaigns g
      JOIN (SELECT lower(btrim(e.profile->>'campaign')) AS name,count(*)::int AS n FROM ${leads}
        WHERE btrim(e.profile->>'campaign')<>'' GROUP BY 1) n ON n.name=lower(g.name)`))
      out.counts[String(row.id)] = Number(row.n)
  }

  // A ringing call shows on every screen.
  const live =
    (await get(sql`SELECT ${callColumns} FROM campus.interactions i WHERE i.channel='Call'
      AND i.status IN ('Incoming','Connected','Ringing') AND (i.actor=${staff.login} OR i.status='Incoming')
      AND (i.status<>'Incoming' OR i.created>now()-interval '2 minutes')
    ORDER BY i.created DESC LIMIT 20`)) as never as CRMRecords['log']
  const known = new Set(out.log.map((i) => i.id))
  for (const item of live) {
    if (!known.has(item.id)) out.log.push(item)
    named.add(item.lead)
  }
  out.log.sort((a, b) => Date.parse(b.created) - Date.parse(a.created))

  if (named.size)
    out.enquiries = (await get(
      sql`SELECT ${leadColumns} FROM ${leads} WHERE e.id=ANY(${ids([...named])}) ORDER BY e.updated DESC,e.id`,
    )) as never[]
  if (f.view === 'leads' && f.leads) {
    // Who wrote the note on each lead: whoever added the lead, or the last person to change the note.
    const notes =
      await get(sql`SELECT DISTINCT ON (e.enquiry_id) e.enquiry_id AS id,e.created AS "noteAt",
        CASE WHEN ${byAutomation} THEN NULL ELSE coalesce(d.name,e.actor) END AS "noteBy"
      FROM campus.events e LEFT JOIN campus.directory() d ON d.login=e.actor
      WHERE e.enquiry_id=ANY(${ids(f.leads)}) AND (e.action LIKE '%notes updated'
        OR e.id=(SELECT x.id FROM campus.events x WHERE x.enquiry_id=e.enquiry_id ORDER BY x.created,x.id LIMIT 1))
      ORDER BY e.enquiry_id,e.created DESC`)
    const byLead = new Map(notes.map(({ id, ...note }) => [id, note]))
    out.enquiries = out.enquiries.map((e) => ({ ...e, ...byLead.get(e.id) }))
  }
  if (contacts.size)
    out.contacts = (await get(
      sql`SELECT *,sms_opted AS "smsOpted" FROM campus.contacts WHERE lead=ANY(${ids([...contacts])}) ORDER BY name`,
    )) as never[]
  return out
}

// Counts beside the page names in the menu.
export async function waitingWork(tx: Tx) {
  const [row] = (
    await tx.execute(sql`SELECT s.open AS support,s.overdue AS "supportLate",
      (SELECT count(*)::int FROM campus.enquiries e WHERE ${own} AND stage NOT IN ('Admitted','Lost') AND follow_up IS NOT NULL AND follow_up<=${today}) AS "followUps",
      (SELECT count(*)::int FROM campus.tasks WHERE NOT done AND due<=${today}) AS tasks,
      (SELECT count(*)::int FROM campus.tasks WHERE NOT done AND due<${today}) AS late,
      (SELECT count(*)::int FROM campus.interactions WHERE seen IS NULL AND channel='Email' AND direction='Inbound')
        +(SELECT count(*)::int FROM campus.unknown_mail WHERE seen IS NULL AND status='New') AS emails
      FROM campus.support_counts(true) s`)
  ).rows
  return {
    followUps: Number(row.followUps),
    tasks: Number(row.tasks),
    late: Number(row.late),
    // Emails nobody at the school has opened.
    emails: Number(row.emails),
    support: Number(row.support),
    supportLate: Number(row.supportLate),
  }
}
