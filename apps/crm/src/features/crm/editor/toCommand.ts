import { type Workspace, type Command, dealStages, roles } from '@campus/contracts'
import { Modal } from './types'

export function toCommand(
  f: FormData,
  modal: Modal,
  crm: Workspace['crm'],
  dealStage: string,
): Command {
  const { kind, key } = modal
  const person = crm.contacts.find((x) => x.id === key)
  const deal = crm.deals.find((x) => x.id === key)
  const task = crm.tasks.find((x) => x.id === key)
  const rule = crm.rules.find((x) => x.source === key)
  const pref = crm.connections.find((x) => x.provider === key)
  const lead = deal?.lead || task?.lead || modal.lead
  const v = (k: string) => String(f.get(k) || '').trim()
  const base = { id: key },
    name = v('name'),
    title = v('title'),
    owner = v('owner'),
    due = v('due')
  let cmd: Command
  switch (kind) {
    case 'staff':
      cmd = {
        action: kind,
        login: v('login'),
        role: v('roles') as (typeof roles)[number],
        additional: f.getAll('roles').slice(1) as (typeof roles)[number][],
        active: f.has('active'),
        password: String(f.get('password')),
        name,
      }
      break
    case 'contact':
      cmd = {
        action: kind,
        ...base,
        revision: person?.revision,
        name,
        phone: v('phone'),
        email: v('email'),
        org: v('org') || null,
        owner,
        opted: f.has('opted'),
        consent: f.has('consent'),
        fields: Object.fromEntries(crm.fields.map((field) => [field, v('cf-' + field)])),
      }
      break
    case 'org':
      cmd = { action: kind, ...base, name, city: v('city'), website: v('website') }
      break
    case 'field':
      cmd = { action: kind, name }
      break
    case 'task':
      cmd = {
        action: kind,
        ...base,
        title,
        lead: lead || v('lead'),
        owner,
        due,
        priority: v('priority') as 'High' | 'Normal' | 'Low',
      }
      break
    case 'deal':
      cmd = {
        action: kind,
        ...base,
        revision: deal?.revision,
        title,
        lead: lead || v('lead'),
        amount: Math.round(Number(v('amount')) * 100),
        probability: Number(v('probability')),
        stage: dealStage as (typeof dealStages)[number],
        due,
        reason: v('reason'),
      }
      break
    case 'rule':
      cmd = {
        action: kind,
        source: rule?.source || v('source'),
        owner,
        hours: Number(v('hours')),
        task: v('task'),
        trigger_stage: v('trigger_stage'),
      }
      break
    case 'template':
      cmd = {
        action: kind,
        ...base,
        name,
        channel: v('channel') as 'Email' | 'WhatsApp',
        subject: v('subject'),
        body: v('body'),
      }
      break
    case 'preference':
      cmd = {
        action: kind,
        provider: pref!.provider,
        account: f.has('replaceAccount')
          ? Object.fromEntries(
              [...f.entries()]
                .filter(([k]) => k.startsWith('account.'))
                .map(([k, value]) => [k.slice(8), String(value).trim()]),
            )
          : undefined,
        retention: Number(v('retention') || 30),
        enabled: f.has('enabled'),
      }
      break
  }
  return cmd
}
