import { sql, type Tx } from '@campus/database'
import { automationLogin, providers, type CRM } from '@campus/contracts'
import { member } from './base'
import { messagingOverview, noMessaging } from './messaging'
import { staffOnly, accounts, connectorReady, mayGoLive } from './accounts'
import { answersOverview, enquiryAnswers } from './enquiryReplies'
import { unknownMailCount } from './mail'

export async function dashboard(tx: Tx, school: string): Promise<CRM> {
  const staff = await member(tx)
  if (!staff.permissions.crmRead)
    return {
      login: staff.login,
      role: staff.role,
      staffOnly: staffOnly(),
      messaging: noMessaging,
      newSenders: 0,
      connections: [],
      team: [],
      orgs: [],
      fields: [],
      rules: [],
      stageTasks: [],
      availability: [],
      alerts: [],
      hours: { version: 0, businessHours: false, days: [1, 2, 3, 4, 5, 6], opens: 9, closes: 17 },
      support: { version: 0, owner: null, days: 1 },
      capture: { version: 0, open: false, grades: [], intro: '', keySet: false },
      campaigns: [],
      sequences: [],
      views: [],
      templates: [],
      answers: [],
      answering: { year: 0, unpriced: [] },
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
      live: mayGoLive() && !!saved[provider],
      configured: !!saved[provider],
      canConfigure: staff.permissions.schoolAdmin && connectorReady(),
    }
  })
  return {
    login: staff.login,
    role: staff.role,
    staffOnly: staffOnly(),
    messaging: await messagingOverview(tx),
    newSenders: await unknownMailCount(tx),
    connections,
    team: await get(
      sql`SELECT *,(SELECT array_agg(b.branch_id) FROM campus.staff_branches b WHERE b.login=directory.login) AS branches
        FROM campus.directory() JOIN campus.app_directory() USING(login) WHERE NOT (SELECT campus.own_contacts_only()) OR login=campus.user_ctx() ORDER BY name`,
    ),
    orgs: await get(sql`SELECT * FROM campus.organisations ORDER BY name`),
    fields: (await get(sql`SELECT name FROM campus.custom_fields ORDER BY name`)).map(
      (r) => r.name,
    ),
    rules: await get(sql`SELECT id,version,name,priority,active,sources,grade_from AS "gradeFrom",
      grade_to AS "gradeTo",campaign,days,hour_from AS "hourFrom",hour_to AS "hourTo",method,pool,cap,hours,
      fallback,escalation,last_assigned AS "lastAssigned" FROM campus.assignment_rules ORDER BY priority,name,id`),
    stageTasks:
      await get(sql`SELECT id,version,stage,title,sources,priority,due_days AS "dueDays",active
      FROM campus.stage_tasks ORDER BY stage,title,id`),
    availability:
      await get(sql`SELECT login,away_until::text AS "awayUntil",open_leads AS "openLeads",
      on_leave AS "onLeave" FROM campus.crm_availability() WHERE login<>${automationLogin}`),
    alerts: await get(sql`SELECT id,kind,lead,thread,body,created,read_at IS NOT NULL AS read,
        coalesce(campus.office_thread(thread),false) AS office FROM campus.staff_alerts
      ORDER BY created DESC,id LIMIT 50`),
    hours: (
      await get(
        sql`SELECT version,business_hours AS "businessHours",days,opens,closes FROM campus.crm_settings`,
      )
    )[0] ?? { version: 0, businessHours: false, days: [1, 2, 3, 4, 5, 6], opens: 9, closes: 17 },
    support: (
      await get(
        sql`SELECT version,support_owner AS owner,support_days AS days FROM campus.crm_settings`,
      )
    )[0] ?? { version: 0, owner: null, days: 1 },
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
    views: await get(
      sql`SELECT id,page,name,filters FROM campus.saved_views WHERE login=campus.user_ctx() ORDER BY name`,
    ),
    templates: await get(sql`SELECT * FROM campus.templates ORDER BY name`),
    answers: await enquiryAnswers(tx),
    answering: await answersOverview(tx),
  } as unknown as CRM
}
