import { sql, type Tx } from '@campus/database'
import { dealStages, reportFilter, type CRMReport, type ReportLead } from '@campus/contracts'
import { requireAccess } from './base'
import { logDownload } from './downloads'

// The leads a report covers, as "l". Row security already limits a CRM User to their own contacts.
// Copies closed by a merge are left out, because they would count the same family twice.
function covered(query: unknown) {
  const { period, owner } = reportFilter.parse(query)
  const year = period.startsWith('year:') ? period.slice(5) : null
  const days = Number(period) || null
  return {
    period,
    owner,
    everyone: period === 'all' && !owner,
    leads: sql`SELECT e.id,e.student,e.guardian,e.phone,e.grade,e.source,e.stage,e.lost_reason,e.referred_by,
        e.referral_reward,e.follow_up,e.updated,e.profile,c.email,c.owner,c.deadline,c.responded,
        e.stage NOT IN ('Admitted','Lost') AS open
      FROM campus.enquiries e JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)
      WHERE NOT (e.stage='Lost' AND e.lost_reason LIKE 'Duplicate of %')
        AND (${owner ?? null}::text IS NULL OR c.owner=${owner ?? null})
        AND (${year}::text IS NULL OR trim(e.profile->>'academicYear')=${year})
        AND (${days}::int IS NULL OR e.created>=now()-make_interval(days=>${days}::int))`,
  }
}

type Totals = Omit<
  CRMReport,
  'admitted' | 'funnel' | 'money' | 'months' | 'dealStages' | 'spend' | 'prospects' | 'total'
> & {
  month: string
  steps: { step: number; leads: number; lost: number }[]
  deals: {
    stage: string
    month: string
    deals: number
    late: number
    value: number
    likely: number
  }[]
}

export async function crmReport(tx: Tx, query: unknown): Promise<CRMReport> {
  await requireAccess(tx, 'crmRead')
  const { leads, everyone } = covered(query)
  const list = (columns: ReturnType<typeof sql>) =>
    sql`(SELECT coalesce(jsonb_agg(x),'[]') FROM (${columns}) x)`
  const [row] = (
    await tx.execute(sql`WITH l AS MATERIALIZED (${leads}),
    today AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS day),
    deal AS MATERIALIZED (SELECT d.* FROM campus.deals d JOIN l ON l.id=d.lead),
    task AS MATERIALIZED (SELECT t.* FROM campus.tasks t JOIN l ON l.id=t.lead),
    -- How far a lost lead got and when a deal was won are only in the recorded events.
    past AS (
      SELECT v.enquiry_id AS lead,v.action,v.created,
        max(v.created) FILTER (WHERE v.action LIKE 'Deal · %' AND v.action<>'Deal · Won')
          OVER (PARTITION BY v.enquiry_id) AS reopened
      FROM campus.events v WHERE (v.action LIKE 'Stage changed to %' OR v.action LIKE 'Deal · %'
          OR v.action='Online application received')
        AND v.enquiry_id IN (SELECT id FROM l WHERE stage='Lost' UNION SELECT lead FROM deal WHERE stage='Won')),
    history AS MATERIALIZED (
      SELECT lead,
        max(CASE WHEN action LIKE 'Stage changed to Contacted%' THEN 1
          WHEN action LIKE 'Stage changed to Visit scheduled%' THEN 2
          WHEN action LIKE 'Stage changed to Applied%' OR action='Online application received' THEN 3
          ELSE 0 END) AS step,
        -- The first save as Won counts, not later edits to a deal that was already won.
        (min(created) FILTER (WHERE action='Deal · Won' AND (reopened IS NULL OR created>reopened))
          AT TIME ZONE 'Asia/Kolkata')::date AS won
      FROM past GROUP BY lead),
    ads AS (SELECT id,name,source,spend::float8 AS spend,lower(trim(name)) AS key,lower(trim(source)) AS channel
      FROM campus.campaigns)
    SELECT to_char(today.day,'YYYY-MM') AS month,
      -- Offered whatever the filters are, so a person can always switch to another year.
      (SELECT coalesce(jsonb_agg(y ORDER BY y),'[]') FROM (SELECT DISTINCT trim(e.profile->>'academicYear') AS y
        FROM campus.enquiries e JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)) q WHERE y<>'')
        AS years,
      ${list(sql`SELECT step,count(*) AS leads,count(*) FILTER (WHERE stage='Lost') AS lost FROM (
          SELECT l.stage,CASE l.stage WHEN 'Contacted' THEN 1 WHEN 'Visit scheduled' THEN 2 WHEN 'Applied' THEN 3
            WHEN 'Admitted' THEN 4 WHEN 'Lost' THEN coalesce(h.step,0) ELSE 0 END AS step
          FROM l LEFT JOIN history h ON h.lead=l.id) s GROUP BY step`)} AS steps,
      -- A win recorded before events were kept falls back to its closing date, never a future one.
      ${list(sql`SELECT stage,to_char(at,'YYYY-MM') AS month,count(*) AS deals,
          count(*) FILTER (WHERE due<today.day) AS late,sum(amount)::float8 AS value,
          sum(amount*probability/100.0)::float8 AS likely
        FROM (SELECT d.*,CASE WHEN d.stage='Won' THEN coalesce(h.won,least(d.due,today.day))
            ELSE greatest(d.due,date_trunc('month',today.day)::date) END AS at
          FROM deal d LEFT JOIN history h ON h.lead=d.lead) d GROUP BY 1,2`)} AS deals,
      (SELECT count(*) FROM l WHERE stage='Lost')::int AS lost,
      ${list(sql`SELECT coalesce(nullif(lost_reason,''),'No reason recorded') AS name,count(*) AS leads
        FROM l WHERE stage='Lost' GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 6`)} AS "lostReasons",
      ${list(sql`SELECT coalesce(s.name,a.name) AS name,coalesce(s.leads,0) AS leads,
          coalesce(s.admitted,0) AS admitted,CASE WHEN ${everyone} THEN coalesce(a.spend,0) END AS spend
        FROM (SELECT source AS name,count(*) AS leads,count(*) FILTER (WHERE stage='Admitted') AS admitted
          FROM l GROUP BY source) s
        FULL JOIN (SELECT channel,min(source) AS name,sum(spend) AS spend FROM ads GROUP BY channel) a
          ON a.channel=lower(s.name)
        WHERE s.name IS NOT NULL OR (${everyone} AND a.spend>0) ORDER BY 3 DESC,2 DESC,1`)} AS sources,
      ${list(sql`SELECT a.id,a.name,a.source,count(l.id) AS leads,
          count(*) FILTER (WHERE l.stage='Admitted') AS admitted,CASE WHEN ${everyone} THEN a.spend END AS spend
        FROM ads a LEFT JOIN l ON lower(trim(l.profile->>'campaign'))=a.key
        GROUP BY a.id,a.name,a.source,a.spend ORDER BY 5 DESC,4 DESC,2 LIMIT 20`)} AS campaigns,
      -- Only open leads can still be waiting for a first reply.
      ${list(sql`SELECT owner AS login,count(*) AS leads,count(*) FILTER (WHERE open) AS open,
          count(*) FILTER (WHERE stage='Admitted') AS admitted,count(responded) AS answered,
          count(*) FILTER (WHERE responded<=coalesce(deadline,responded)) AS "onTime",
          count(*) FILTER (WHERE open AND responded IS NULL) AS waiting,
          count(*) FILTER (WHERE open AND responded IS NULL AND deadline<now()) AS overdue,
          (SELECT count(*) FROM task t WHERE t.owner=l.owner AND NOT t.done AND t.due<today.day) AS "lateTasks"
        FROM l CROSS JOIN today GROUP BY owner,today.day ORDER BY 4 DESC,2 DESC,1`)} AS counsellors,
      ${list(sql`SELECT referred_by AS name,count(*) AS leads,count(*) FILTER (WHERE referral_reward='Due') AS due
        FROM l WHERE referred_by<>'' GROUP BY 1 ORDER BY 2 DESC,3 DESC,1 LIMIT 6`)} AS referrals,
      (SELECT count(*) FROM l WHERE referral_reward='Due')::int AS "rewardsDue",
      (SELECT jsonb_build_object('open',count(*) FILTER (WHERE NOT done),
        'late',count(*) FILTER (WHERE NOT done AND due<today.day),'done',count(*) FILTER (WHERE done))
        FROM task) AS tasks,
      (SELECT jsonb_build_object('whatsapp',count(*) FILTER (WHERE channel='WhatsApp'),
        'email',count(*) FILTER (WHERE channel='Email'),'calls',count(*) FILTER (WHERE channel='Call'),
        'missed',count(*) FILTER (WHERE channel='Call' AND status='Missed'))
        FROM campus.interactions i JOIN l ON l.id=i.lead) AS contact
    FROM today`)
  ).rows
  const { month, steps, deals, ...rest } = row as unknown as Totals

  const sum = <T>(items: T[], pick: (item: T) => number) => items.reduce((v, i) => v + pick(i), 0)
  const won = deals.filter((d) => d.stage === 'Won')
  const open = deals.filter((d) => d.stage !== 'Won' && d.stage !== 'Lost')
  const key = (offset: number) => {
    const [y, m] = month.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 7)
  }
  const later = open.filter((d) => d.month > key(3))
  const stages = ['New', 'Contacted', 'Visit scheduled', 'Applied', 'Admitted']
  return {
    ...rest,
    total: sum(steps, (s) => s.leads),
    admitted: sum(rest.counsellors, (c) => c.admitted),
    funnel: stages.map((stage, i) => ({
      stage,
      count: sum(
        steps.filter((s) => s.step >= i),
        (s) => s.leads,
      ),
      lost: steps.find((s) => s.step === i)?.lost ?? 0,
    })),
    money: {
      won: sum(won, (d) => d.value),
      open: sum(open, (d) => d.value),
      likely: sum(open, (d) => d.likely),
      later: sum(later, (d) => d.value),
      laterDeals: sum(later, (d) => d.deals),
    },
    months: [-2, -1, 0, 1, 2, 3].map(key).map((k) => {
      const closed = won.filter((d) => d.month === k),
        due = open.filter((d) => d.month === k)
      return {
        key: k,
        won: sum(closed, (d) => d.value),
        wonDeals: sum(closed, (d) => d.deals),
        open: sum(due, (d) => d.value),
        openDeals: sum(due, (d) => d.deals),
        late: sum(due, (d) => d.late),
        likely: sum(due, (d) => d.likely),
      }
    }),
    dealStages: dealStages.map((stage) => {
      const mine = deals.filter((d) => d.stage === stage)
      return {
        stage,
        deals: sum(mine, (d) => d.deals),
        value: sum(mine, (d) => d.value),
        likely: stage === 'Lost' ? 0 : sum(mine, (d) => (stage === 'Won' ? d.value : d.likely)),
      }
    }),
    spend: everyone ? sum(rest.sources, (s) => s.spend ?? 0) : null,
    prospects: await prospects(tx, leads),
  }
}

// The open leads most likely to join. Keep the points the same as leadScore in the CRM app.
async function prospects(tx: Tx, leads: ReturnType<typeof sql>): Promise<CRMReport['prospects']> {
  const { rows } = await tx.execute(sql`WITH l AS MATERIALIZED (${leads}),
    heard AS (SELECT i.lead,max(i.created) AS last,count(*) FILTER (WHERE i.direction='Inbound') AS replies
      FROM campus.interactions i JOIN l ON l.id=i.lead WHERE l.open GROUP BY i.lead),
    visit AS (SELECT v.lead,bool_or(v.status='Attended') AS attended,bool_or(v.status='No show') AS missed
      FROM campus.visits v JOIN l ON l.id=v.lead WHERE l.open GROUP BY v.lead),
    points AS (SELECT l.*,coalesce(h.replies,0)::int AS replies,
        CASE l.profile->>'temperature' WHEN 'Hot' THEN 30 WHEN 'Warm' THEN 15 WHEN 'Cold' THEN -10 ELSE 0 END AS warmth,
        CASE l.stage WHEN 'Contacted' THEN 10 WHEN 'Visit scheduled' THEN 20 WHEN 'Applied' THEN 30 ELSE 0 END AS progress,
        CASE WHEN l.source IN ('Referral','Walk-in') THEN 10 ELSE 0 END AS origin,
        least(20,coalesce(h.replies,0)*10)::int AS talk,
        CASE WHEN v.attended THEN 20 ELSE 0 END AS visited,
        CASE WHEN v.missed THEN -10 ELSE 0 END AS absent,
        CASE WHEN greatest(l.updated,h.last)>=now()-interval '7 days' THEN 10
          WHEN greatest(l.updated,h.last)<now()-interval '30 days' THEN -15 ELSE 0 END AS recent,
        CASE WHEN l.follow_up<(now() AT TIME ZONE 'Asia/Kolkata')::date THEN -10 ELSE 0 END AS late,
        CASE WHEN l.phone<>'' AND l.email<>'' THEN 5 ELSE 0 END AS reachable
      FROM l LEFT JOIN heard h ON h.lead=l.id LEFT JOIN visit v ON v.lead=l.id WHERE l.open)
    SELECT id,student,grade,stage,owner,source,replies,profile->>'temperature' AS temperature,
      warmth,origin,talk,visited,recent,reachable,
      greatest(0,least(100,20+warmth+progress+origin+talk+visited+absent+recent+late+reachable)) AS score
    FROM points ORDER BY score DESC,updated DESC,id LIMIT 5`)
  return rows.map((r) => {
    const why: [string, unknown][] = [
      [r.temperature + ' lead', r.warmth],
      ['Visited the school', r.visited],
      [r.replies + (r.replies === 1 ? ' reply' : ' replies') + ' from the family', r.talk],
      ['Came by ' + String(r.source).toLowerCase(), r.origin],
      ['Active this week', r.recent],
      ['Phone and email known', r.reachable],
    ]
    return {
      id: String(r.id),
      student: String(r.student),
      grade: r.grade === null ? null : Number(r.grade),
      stage: String(r.stage),
      owner: String(r.owner),
      score: Number(r.score),
      reasons: why
        .filter((w) => Number(w[1]) > 0)
        .sort((x, y) => Number(y[1]) - Number(x[1]))
        .slice(0, 2)
        .map((w, i) => (i ? w[0][0].toLowerCase() + w[0].slice(1) : w[0])),
    }
  })
}

// The rows behind Export CSV, for the same leads as the report on screen.
export async function downloadReport(
  tx: Tx,
  input: unknown,
  address: string,
): Promise<ReportLead[]> {
  await requireAccess(tx, 'crmAdmin')
  const { leads, period, owner } = covered(input)
  const { rows } = await tx.execute(sql`WITH l AS MATERIALIZED (${leads}),
      deal AS (SELECT lead,sum(amount)::float8 AS amount FROM campus.deals GROUP BY lead),
      task AS (SELECT lead,count(*)::int AS open FROM campus.tasks WHERE NOT done GROUP BY lead)
    SELECT l.student,l.guardian,l.source,l.stage,l.owner,l.deadline,l.responded,
      coalesce(deal.amount,0) AS deals,coalesce(task.open,0) AS "openTasks"
    FROM l LEFT JOIN deal ON deal.lead=l.id LEFT JOIN task ON task.lead=l.id ORDER BY l.updated DESC,l.id`)
  const time =
    period === 'all'
      ? 'All time'
      : period.startsWith('year:')
        ? 'Joining ' + period.slice(5)
        : `Last ${period} days`
  const filters = time + (owner ? ', owner ' + owner : '')
  await logDownload(tx, 'Lead report', rows.length, filters, address)
  return rows as unknown as ReportLead[]
}
