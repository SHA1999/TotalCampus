import { useState, type FormEvent } from 'react'
import { dealStages, roles, sources, stages, type Workspace, type Command } from '@campus/contracts'
import { Dialog, day, request } from './ui'
export type Modal = {
  kind: 'contact' | 'org' | 'deal' | 'task' | 'rule' | 'field' | 'template' | 'staff' | 'preference'
  key?: string
  lead?: string
}
export type Send = (cmd: Command, msg?: string) => Promise<boolean>
export function StaffLogin({
  submit,
  close,
}: {
  submit: (token: string) => void
  close?: () => void
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  return (
    <form
      onSubmit={async (ev) => {
        ev.preventDefault()
        setBusy(true)
        setError('')
        try {
          const data = Object.fromEntries(new FormData(ev.currentTarget))
          const result = await request<{ token: string }>('login', undefined, data)
          submit(result.token)
        } catch (e) {
          setError((e as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <div className="grid">
        <label className="full">
          School
          <select name="school">
            <option value="maple">Maple Grove School</option>
            <option value="cedar">Cedar Heights School</option>
          </select>
        </label>
        <label className="full">
          Username
          <input autoComplete="username" required name="login" />
        </label>
        <label className="full">
          Password
          <input type="password" autoComplete="current-password" required name="password" />
        </label>
      </div>
      {error && <div role="alert">{error}</div>}
      <footer>
        {close && (
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
        )}
        <button className="primary" disabled={busy}>
          Sign in
        </button>
      </footer>
    </form>
  )
}
const titles = {
  contact: 'contact',
  org: 'organisation',
  deal: 'deal',
  task: 'task',
  rule: 'assignment rule',
  field: 'custom field',
  template: 'template',
  staff: 'team member',
  preference: 'connector',
}
export function CRMEditor({
  data,
  modal,
  close,
  send,
}: {
  data: Workspace
  modal: Modal
  close: () => void
  send: Send
}) {
  const { crm } = data,
    { kind, key } = modal
  const person = crm.contacts.find((x) => x.id === key)
  const org = crm.orgs.find((x) => x.id === key)
  const deal = crm.deals.find((x) => x.id === key)
  const task = crm.tasks.find((x) => x.id === key)
  const rule = crm.rules.find((x) => x.source === key)
  const staff = crm.team.find((x) => x.login === key)
  const template = crm.templates.find((x) => x.id === key)
  const pref = crm.connections.find((x) => x.provider === key)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dealStage, setDealStage] = useState<string>(deal?.stage || 'Qualified')
  const lead = deal?.lead || task?.lead || modal.lead
  const owner =
    rule?.owner ||
    person?.owner ||
    task?.owner ||
    crm.contacts.find((x) => x.lead === lead)?.owner ||
    crm.login
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy) return
    const f = new FormData(e.currentTarget),
      v = (k: string) => String(f.get(k) || '').trim()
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
          role: v('role') as (typeof roles)[number],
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
          retention: Number(v('retention') || 30),
          enabled: f.has('enabled'),
        }
        break
    }
    setBusy(true)
    try {
      if (await send(cmd, 'Changes saved')) close()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const agents = (
    <label>
      Assigned to
      <select name="owner" defaultValue={owner} required>
        {crm.team
          .filter((u) => u.active && u.role !== 'Viewer')
          .map((u) => (
            <option key={u.login} value={u.login}>
              {u.name}
            </option>
          ))}
      </select>
    </label>
  )
  const options = (xs: readonly string[]) => xs.map((x) => <option key={x}>{x}</option>)
  const check = (key: string, label: string, enabled?: boolean) => (
    <label className="check full">
      <input name={key} type="checkbox" defaultChecked={enabled} />
      {label}
    </label>
  )
  return (
    <Dialog
      title={(key ? 'Edit ' : 'New ') + titles[kind]}
      close={() => {
        if (!busy) close()
      }}
    >
      <form onSubmit={submit}>
        <div className="grid">
          {kind === 'staff' && (
            <>
              <label>
                Full name
                <input required name="name" defaultValue={staff?.name} />
              </label>
              <label>
                Username
                <input
                  required
                  name="login"
                  pattern="[a-z][a-z0-9_\-]{1,39}"
                  readOnly={!!staff}
                  defaultValue={staff?.login}
                />
              </label>
              <label>
                Role
                <select name="role" defaultValue={staff?.role || 'Counsellor'}>
                  {options(roles)}
                </select>
              </label>
              <label>
                {staff ? 'Reset password (optional)' : 'Password'}
                <input
                  autoComplete="new-password"
                  name="password"
                  required={!staff}
                  minLength={12}
                  placeholder="12 characters minimum"
                  type="password"
                />
              </label>
              {check('active', 'Active account', staff?.active ?? true)}
            </>
          )}
          {kind === 'org' && (
            <>
              <label className="full">
                Organisation name
                <input name="name" required defaultValue={org?.name} />
              </label>
              <label>
                City
                <input name="city" defaultValue={org?.city} />
              </label>
              <label>
                Website
                <input
                  type="url"
                  placeholder="https://"
                  name="website"
                  defaultValue={org?.website}
                />
              </label>
            </>
          )}
          {kind === 'contact' && (
            <>
              <label>
                Contact name
                <input required name="name" readOnly={!!person?.lead} defaultValue={person?.name} />
              </label>
              <label>
                Mobile number
                <input
                  required
                  name="phone"
                  readOnly={!!person?.lead}
                  pattern="[6-9][0-9]{9}"
                  defaultValue={person?.phone}
                />
              </label>
              {person?.lead && (
                <small className="full muted">
                  Update the guardian name and phone in Admissions.
                </small>
              )}
              <label className="full">
                Email address
                <input type="email" name="email" defaultValue={person?.email} />
              </label>
              <label>
                Organisation
                <select name="org" defaultValue={person?.org || ''}>
                  <option value="">None</option>
                  {crm.orgs.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              {agents}
              {crm.fields.map((field) => (
                <label key={field}>
                  {field}
                  <input
                    maxLength={140}
                    name={'cf-' + field}
                    defaultValue={person?.fields[field] || ''}
                  />
                </label>
              ))}
              {check('opted', 'Guardian opted in to WhatsApp', person?.opted)}
              {check('consent', 'Guardian consented to call recording', person?.consent)}
            </>
          )}
          {(kind === 'task' || kind === 'deal') && (
            <>
              <label className="full">
                Enquiry
                <select name="lead" required disabled={!!lead} defaultValue={lead || ''}>
                  <option value="" disabled>
                    Choose a student
                  </option>
                  {data.enquiries.map((e) => (
                    <option value={e.id} key={e.id}>
                      {e.student} · Class {e.grade} · {e.guardian}
                    </option>
                  ))}
                </select>
              </label>
              <label className="full">
                {kind === 'deal' ? 'Deal name' : 'Task title'}
                <input name="title" required defaultValue={deal?.title || task?.title} />
              </label>
              <label>
                {kind === 'deal' ? 'Expected close' : 'Due date'}
                <input
                  required
                  type="date"
                  name="due"
                  defaultValue={deal?.due || task?.due || day()}
                />
              </label>
            </>
          )}
          {kind === 'task' && (
            <>
              {agents}
              <label>
                Priority
                <select name="priority" defaultValue={task?.priority || 'Normal'}>
                  {options(['High', 'Normal', 'Low'])}
                </select>
              </label>
            </>
          )}
          {kind === 'deal' && (
            <>
              <label>
                Value (₹)
                <input
                  type="number"
                  name="amount"
                  min="0"
                  step="0.01"
                  required
                  defaultValue={deal ? deal.amount / 100 : undefined}
                />
              </label>
              <label>
                Deal stage
                <select value={dealStage} onChange={(e) => setDealStage(e.target.value)}>
                  {options(dealStages)}
                </select>
              </label>
              <label>
                Probability (%)
                <input
                  type="number"
                  name="probability"
                  min="0"
                  max="100"
                  required
                  defaultValue={deal?.probability ?? 50}
                />
              </label>
              {dealStage === 'Lost' && (
                <label className="full">
                  Reason for loss
                  <input name="reason" required defaultValue={deal?.reason} />
                </label>
              )}
            </>
          )}
          {kind === 'rule' && (
            <>
              <label>
                Enquiry source
                <select name="source" disabled={!!rule} defaultValue={rule?.source}>
                  {options(sources.filter((s) => rule || !crm.rules.some((r) => r.source === s)))}
                </select>
              </label>
              {agents}
              <label>
                First response (hours)
                <input
                  type="number"
                  name="hours"
                  min={1}
                  max={720}
                  defaultValue={rule?.hours || 24}
                  required
                />
              </label>
              <label>
                Create task at stage
                <select name="trigger_stage" defaultValue={rule?.trigger_stage}>
                  {options(stages)}
                </select>
              </label>
              <label className="full">
                Automatic task title
                <input
                  name="task"
                  placeholder="Leave blank for assignment only"
                  defaultValue={rule?.task}
                />
              </label>
              <small className="full muted">
                Assignment and response deadlines apply to new enquiries. Tasks are due on the day a
                record enters the selected stage.
              </small>
            </>
          )}
          {kind === 'field' && (
            <label className="full">
              Contact field label
              <input name="name" required maxLength={50} placeholder="Previous school" />
            </label>
          )}
          {kind === 'template' && (
            <>
              <label>
                Template name
                <input required name="name" defaultValue={template?.name} />
              </label>
              <label>
                Channel
                <select name="channel" defaultValue={template?.channel}>
                  {options(['Email', 'WhatsApp'])}
                </select>
              </label>
              <label className="full">
                Email subject or approved WhatsApp template name
                <input name="subject" defaultValue={template?.subject} />
              </label>
              <label className="full">
                Message
                <textarea required name="body" rows={5} defaultValue={template?.body} />
              </label>
              <small className="full muted">
                Use {'{{guardian}}'} or {'{{student}}'} to personalise local templates.
              </small>
            </>
          )}
          {pref && (
            <>
              <strong className="full">
                {pref.provider} ·{' '}
                {pref.live ? 'Provider credentials configured' : 'No live credentials'}
              </strong>
              {check('enabled', 'Enable connector', pref.enabled)}
              {['Exotel', 'Twilio'].includes(pref.provider) && (
                <label className="full">
                  Keep new recordings for (days)
                  <input
                    required
                    type="number"
                    min="1"
                    max="365"
                    name="retention"
                    defaultValue={pref.retention}
                  />
                </label>
              )}
              <p className="full muted">
                Credentials are managed on the server. The demo only simulates delivery.
              </p>
            </>
          )}
        </div>
        {error && <div role="alert">{error}</div>}
        <footer>
          <button className="secondary" type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Save {titles[kind]}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
