import { sql, type Tx } from '@campus/database'
import { providers, type CRM } from '@campus/contracts'
import { member } from './base'
import { messagingOverview, noMessaging } from './messaging'
import { staffOnly, accounts, connectorReady } from './accounts'

export async function dashboard(tx: Tx, school: string): Promise<CRM> {
  const staff = await member(tx)
  if (!staff.permissions.crmRead)
    return {
      login: staff.login,
      role: staff.role,
      staffOnly: staffOnly(),
      messaging: noMessaging,
      connections: [],
      team: [],
      contacts: [],
      orgs: [],
      fields: [],
      tasks: [],
      deals: [],
      rules: [],
      stageTasks: [],
      availability: [],
      assignments: [],
      alerts: [],
      duplicates: [],
      hours: { version: 0, businessHours: false, days: [1, 2, 3, 4, 5, 6], opens: 9, closes: 17 },
      capture: { version: 0, open: false, grades: [], intro: '', keySet: false },
      campaigns: [],
      sequences: [],
      runs: [],
      visits: [],
      views: [],
      templates: [],
      log: [],
      media: [],
    }
  const get = async (query: ReturnType<typeof sql>) => (await tx.execute(query)).rows
  const preferences = await get(sql`SELECT * FROM campus.preferences`)
  const saved = connectorReady() ? accounts(school) : {}
  const connections = providers.map((provider) => {
    const p = preferences.find((row) => row.provider === provider)
    return {
      provider,
      enabled: p?.enabled ?? true,
      retention: p?.retention ?? 30,
      live: process.env.TC_LIVE === '1' && !!saved[provider],
      configured: !!saved[provider],
      canConfigure: staff.permissions.schoolAdmin && connectorReady(),
    }
  })
  return {
    login: staff.login,
    role: staff.role,
    staffOnly: staffOnly(),
    messaging: await messagingOverview(tx),
    connections,
    team: await get(
      sql`SELECT * FROM campus.directory() JOIN campus.app_directory() USING(login) WHERE NOT campus.own_contacts_only() OR login=campus.user_ctx() ORDER BY name`,
    ),
    contacts: await get(sql`SELECT *,sms_opted AS "smsOpted" FROM campus.contacts ORDER BY name`),
    orgs: await get(sql`SELECT * FROM campus.organisations ORDER BY name`),
    fields: (await get(sql`SELECT name FROM campus.custom_fields ORDER BY name`)).map(
      (r) => r.name,
    ),
    tasks: await get(
      sql`SELECT id,lead,title,owner,priority,due::text,done FROM campus.tasks ORDER BY done,due,id`,
    ),
    deals: await get(
      sql`SELECT id,lead,title,amount::float8,stage,probability,due::text,reason,revision FROM campus.deals ORDER BY due,id`,
    ),
    rules: await get(sql`SELECT id,version,name,priority,active,sources,grade_from AS "gradeFrom",
      grade_to AS "gradeTo",campaign,days,hour_from AS "hourFrom",hour_to AS "hourTo",method,pool,cap,hours,
      fallback,escalation,last_assigned AS "lastAssigned" FROM campus.assignment_rules ORDER BY priority,name,id`),
    stageTasks:
      await get(sql`SELECT id,version,stage,title,sources,priority,due_days AS "dueDays",active
      FROM campus.stage_tasks ORDER BY stage,title,id`),
    availability:
      await get(sql`SELECT login,away_until::text AS "awayUntil",open_leads AS "openLeads",
      on_leave AS "onLeave" FROM campus.crm_availability()`),
    assignments:
      await get(sql`SELECT l.id,l.lead,l.owner,l.previous,r.name AS rule,l.reason,l.note,l.actor,l.created
      FROM campus.assignment_log l LEFT JOIN campus.assignment_rules r ON r.id=l.rule_id
      ORDER BY l.created DESC,l.id LIMIT 2000`),
    alerts:
      await get(sql`SELECT id,kind,lead,body,created,read_at IS NOT NULL AS read FROM campus.staff_alerts
      ORDER BY created DESC,id LIMIT 50`),
    duplicates: await get(sql`SELECT a.id AS lead,b.id AS match,
        CASE WHEN a.phone<>'' AND a.phone=b.phone THEN 'Same mobile number and student name'
          ELSE 'Same email and student name' END AS reason
      FROM campus.enquiries a JOIN campus.contacts ca ON (ca.school_id,ca.lead)=(a.school_id,a.id)
      JOIN campus.enquiries b ON b.school_id=a.school_id AND b.id>a.id AND lower(b.student)=lower(a.student)
      JOIN campus.contacts cb ON (cb.school_id,cb.lead)=(b.school_id,b.id)
      WHERE a.stage<>'Lost' AND b.stage<>'Lost' AND NOT (a.stage='Admitted' AND b.stage='Admitted')
        AND ((a.phone<>'' AND a.phone=b.phone) OR (ca.email<>'' AND lower(ca.email)=lower(cb.email)))
      ORDER BY a.created DESC LIMIT 200`),
    hours: (
      await get(
        sql`SELECT version,business_hours AS "businessHours",days,opens,closes FROM campus.crm_settings`,
      )
    )[0] ?? { version: 0, businessHours: false, days: [1, 2, 3, 4, 5, 6], opens: 9, closes: 17 },
    capture: (
      await get(sql`SELECT version,capture_open AS open,capture_grades AS grades,capture_intro AS intro,
        campus.capture_key_set() AS "keySet" FROM campus.crm_settings`)
    )[0] ?? {
      version: 0,
      open: false,
      grades: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      intro: '',
      keySet: false,
    },
    campaigns: (
      await get(
        sql`SELECT id,version,name,source,starts::text,ends::text,spend,active FROM campus.campaigns ORDER BY starts DESC,name`,
      )
    ).map((c) => ({ ...c, spend: Number(c.spend) / 100 })),
    sequences: await get(
      sql`SELECT id,version,name,stage,sources,steps,active FROM campus.sequences ORDER BY name`,
    ),
    runs: await get(
      sql`SELECT id,sequence_id AS sequence,lead,step,due,status,reason FROM campus.sequence_runs ORDER BY started DESC LIMIT 2000`,
    ),
    visits: await get(
      sql`SELECT id,version,lead,kind,starts,host,status,note FROM campus.visits ORDER BY starts DESC LIMIT 2000`,
    ),
    views: await get(
      sql`SELECT id,page,name,filters FROM campus.saved_views WHERE login=campus.user_ctx() ORDER BY name`,
    ),
    templates: await get(sql`SELECT * FROM campus.templates ORDER BY name`),
    log: await get(
      sql`SELECT id,lead,actor,channel,direction,provider,destination,subject,body,status,seconds,created FROM campus.interactions ORDER BY created DESC`,
    ),
    media:
      staff.role === 'Viewer'
        ? []
        : await get(
            sql`SELECT id,lead,call_id,filename,kind,bytes,created,expires FROM campus.media WHERE expires IS NULL OR expires>now() ORDER BY created DESC`,
          ),
  } as unknown as CRM
}
