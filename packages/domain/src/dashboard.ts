import { sql, type Tx } from '@campus/database'
import { providers, type CRM } from '@campus/contracts'
import { member } from './base'
import { staffOnly, accounts, connectorReady } from './accounts'

export async function dashboard(tx: Tx, school: string): Promise<CRM> {
  const staff = await member(tx)
  if (!staff.permissions.crmRead)
    return {
      login: staff.login,
      role: staff.role,
      staffOnly: staffOnly(),
      connections: [],
      team: [],
      contacts: [],
      orgs: [],
      fields: [],
      tasks: [],
      deals: [],
      rules: [],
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
    connections,
    team: await get(
      sql`SELECT * FROM campus.directory() JOIN campus.app_directory() USING(login) WHERE NOT campus.own_contacts_only() OR login=campus.user_ctx() ORDER BY name`,
    ),
    contacts: await get(sql`SELECT * FROM campus.contacts ORDER BY name`),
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
    rules: !staff.permissions.crmAdmin
      ? []
      : await get(sql`SELECT * FROM campus.rules ORDER BY source`),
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
