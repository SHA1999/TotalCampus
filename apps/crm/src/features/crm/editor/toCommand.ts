import type { CRMData } from '../records'
import {
  type Command,
  dealStages,
  roles,
  assignmentMethods,
  escalations,
  type Stage,
  type MessageChannel,
  type MessageKind,
  type SmsProvider,
  sequenceChannels,
  visitKinds,
  visitStatuses,
} from '@campus/contracts'
import { Modal } from './types'

export function toCommand(
  f: FormData,
  modal: Modal,
  crm: CRMData['crm'],
  dealStage: string,
): Command {
  const { kind, key } = modal
  const person = crm.contacts.find((x) => x.id === key)
  const deal = crm.deals.find((x) => x.id === key)
  const org = crm.orgs.find((x) => x.id === key)
  const task = crm.tasks.find((x) => x.id === key)
  const rule = crm.rules.find((x) => x.id === key)
  const stageTask = crm.stageTasks.find((x) => x.id === key)
  const pref = crm.connections.find((x) => x.provider === key)
  const lead = deal?.lead || task?.lead || modal.lead
  const v = (k: string) => String(f.get(k) || '').trim()
  const base = { id: key },
    name = v('name'),
    title = v('title'),
    owner = v('owner'),
    due = v('due')
  const channels = f
    .getAll('channels')
    .map(String)
    .filter((c) => c !== 'none') as MessageChannel[]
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
        branches: f.getAll('branches').map(String),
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
        smsOpted: f.has('smsOpted'),
        consent: f.has('consent'),
        fields: Object.fromEntries(crm.fields.map((field) => [field, v('cf-' + field)])),
      }
      break
    case 'org':
      cmd = {
        action: kind,
        ...base,
        revision: org?.revision,
        name,
        city: v('city'),
        website: v('website'),
      }
      break
    case 'field':
      cmd = { action: kind, name }
      break
    case 'task':
      cmd = {
        action: kind,
        ...base,
        revision: task?.revision,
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
        id: rule?.id ?? crypto.randomUUID(),
        version: rule?.version ?? 0,
        name,
        priority: Number(v('priority')),
        active: f.has('active'),
        sources: f.getAll('sources').map(String),
        gradeFrom: Number(v('gradeFrom')),
        gradeTo: Number(v('gradeTo')),
        campaign: v('campaign'),
        days: f.getAll('days').map(Number),
        hourFrom: Number(v('hourFrom')),
        hourTo: Number(v('hourTo')),
        method: v('method') as (typeof assignmentMethods)[number],
        pool: f.getAll('pool').map(String),
        cap: v('cap') ? Number(v('cap')) : null,
        hours: Number(v('hours')),
        fallback: v('fallback') && v('fallback') !== 'none' ? v('fallback') : null,
        escalation: v('escalation') as (typeof escalations)[number],
      }
      break
    case 'support':
      cmd = {
        action: kind,
        version: crm.hours.version,
        owner: v('owner') === 'none' ? null : v('owner'),
        days: Number(v('days')),
      }
      break
    case 'hours':
      cmd = {
        action: kind,
        version: crm.hours.version,
        businessHours: f.has('businessHours'),
        days: f.getAll('days').map(Number),
        opens: Number(v('opens')),
        closes: Number(v('closes')),
      }
      break
    case 'campaign': {
      const c = crm.campaigns.find((x) => x.id === key)
      cmd = {
        action: kind,
        id: c?.id ?? crypto.randomUUID(),
        version: c?.version ?? 0,
        name,
        source: v('source'),
        starts: v('starts'),
        ends: v('ends') || null,
        spend: Number(v('spend')),
        active: f.has('active'),
      }
      break
    }
    case 'sequence': {
      const s = crm.sequences.find((x) => x.id === key)
      cmd = {
        action: kind,
        id: s?.id ?? crypto.randomUUID(),
        version: s?.version ?? 0,
        name,
        stage: v('stage') as 'New',
        sources: f.getAll('sources').map(String),
        steps: f.getAll('step').map((k) => ({
          days: Number(v('days-' + k)),
          channel: v('channel-' + k) as (typeof sequenceChannels)[number],
          subject: v('subject-' + k),
          body: v('body-' + k),
        })),
        active: f.has('active'),
      }
      break
    }
    case 'visit': {
      const x = crm.visits.find((y) => y.id === key)
      cmd = {
        action: kind,
        id: x?.id ?? crypto.randomUUID(),
        version: x?.version ?? 0,
        lead: x?.lead ?? modal.lead!,
        kind: v('kind') as (typeof visitKinds)[number],
        starts: v('date') + 'T' + v('time') + ':00+05:30',
        host: v('host'),
        status: (v('status') || 'Scheduled') as (typeof visitStatuses)[number],
        note: v('note'),
      }
      break
    }
    case 'capture':
      cmd = {
        action: kind,
        version: crm.capture.version,
        open: f.has('open'),
        grades: f.getAll('grades').map(Number),
        intro: v('intro'),
      }
      break
    case 'bulkStage':
      cmd = {
        action: kind,
        leads: modal.leads ?? [],
        stage: v('stage') as Exclude<Stage, 'Admitted'>,
        lostReason: v('lostReason'),
      }
      break
    case 'broadcast':
      cmd = {
        action: kind,
        leads: modal.leads ?? [],
        channel: v('channel') as 'Email' | 'WhatsApp',
        subject: v('subject'),
        body: v('body'),
        live: f.has('live'),
      }
      break
    case 'merge': {
      const [one, two] = (key ?? '').split('|')
      const keep = v('keep')
      cmd = { action: kind, keep, remove: keep === one ? two : one }
      break
    }
    case 'stageTask':
      cmd = {
        action: kind,
        id: stageTask?.id ?? crypto.randomUUID(),
        version: stageTask?.version ?? 0,
        stage: v('stage'),
        title,
        sources: f.getAll('sources').map(String),
        priority: v('priority') as 'High' | 'Normal' | 'Low',
        dueDays: Number(v('dueDays')),
        active: f.has('active'),
      }
      break
    case 'away':
      cmd = { action: kind, login: key!, until: due || v('until') }
      break
    case 'reassign':
      cmd = {
        action: kind,
        leads: modal.leads ?? [modal.lead!],
        owner,
        note: v('note'),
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
    case 'answer': {
      const answer = crm.answers.find((x) => x.id === key)
      cmd = {
        action: 'enquiryAnswer',
        id: key ?? crypto.randomUUID(),
        version: answer?.version ?? 0,
        topic: v('topic'),
        words: [
          ...new Set(
            v('words')
              .split(',')
              .map((w) => w.trim())
              .filter(Boolean),
          ),
        ],
        body: v('body'),
        grades: f.getAll('grades').map(Number),
        position:
          answer?.position ?? Math.min(99, Math.max(0, ...crm.answers.map((x) => x.position)) + 1),
      }
      break
    }
    case 'messaging':
      cmd = {
        action: kind,
        version: crm.messaging.settings.version,
        channels,
        smsProvider: v('smsProvider') as SmsProvider,
        codeTemplate: v('codeTemplate'),
        smsLimit: Number(v('smsLimit')),
        reviewUrl: v('reviewUrl'),
        opens: Number(v('opens')),
        closes: Number(v('closes')),
        familyPassword: f.has('familyPassword'),
        familyCode: f.has('familyCode'),
      }
      break
    case 'messageRule':
      cmd = {
        action: kind,
        kind: key as MessageKind,
        version: crm.messaging.rules.find((r) => r.kind === key)!.version,
        enabled: f.has('enabled'),
        channels,
        delayDays: Number(v('delayDays')),
        subject: v('subject'),
        body: v('body'),
        smsTemplate: v('smsTemplate'),
        whatsappTemplate: v('whatsappTemplate'),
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
