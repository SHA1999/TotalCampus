import { leadOwners } from '@campus/contracts'
import type { CRMData } from '../records'
import { Select, Checkbox } from '@campus/ui'
import { useState, type FormEvent } from 'react'
import { Modal, Send } from './types'
import { toCommand } from './toCommand'

type Skipped = { skipped?: { reason: string }[]; changed?: number; sent?: number }
// Bulk actions report how many leads they reached and why any were skipped.
function notice(action: string) {
  if (action === 'testMessage') return 'Test sent'
  if (action !== 'bulkStage' && action !== 'broadcast') return 'Changes saved'
  return (result: unknown) => {
    const r = (result ?? {}) as Skipped
    const done = action === 'bulkStage' ? r.changed + ' leads moved' : r.sent + ' messages sent'
    const skipped = r.skipped ?? []
    return skipped.length
      ? done +
          ' · ' +
          skipped.length +
          ' skipped: ' +
          [...new Set(skipped.map((x) => x.reason))].join(' ')
      : done
  }
}
export function useEditor({
  data,
  modal,
  send,
  close,
}: {
  data: CRMData
  modal: Modal
  send: Send
  close: () => void
}) {
  const { crm } = data,
    { kind, key } = modal
  const person = crm.contacts.find((x) => x.id === key)
  const org = crm.orgs.find((x) => x.id === key)
  const deal = crm.deals.find((x) => x.id === key)
  const task = crm.tasks.find((x) => x.id === key)
  const rule = crm.rules.find((x) => x.id === key)
  const stageTask = crm.stageTasks.find((x) => x.id === key)
  const member = crm.availability.find((x) => x.login === key)
  const staff = crm.team.find((x) => x.login === key)
  const template = crm.templates.find((x) => x.id === key)
  const pref = crm.connections.find((x) => x.provider === key)
  const messageRule = crm.messaging.rules.find((x) => x.kind === key)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dealStage, setDealStage] = useState<string>(deal?.stage || 'Qualified')
  const lead = deal?.lead || task?.lead || modal.lead
  const owner =
    person?.owner || task?.owner || crm.contacts.find((x) => x.lead === lead)?.owner || crm.login
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy) return
    const form = new FormData(e.currentTarget)
    if (kind === 'staff' && !form.has('roles')) {
      setError('Choose at least one app role.')
      return
    }
    // Saving a username that exists would change that person's name, roles and password.
    const taken =
      kind === 'staff' && !staff && crm.team.find((x) => x.login === String(form.get('login')))
    if (taken) {
      setError(
        `Username ${taken.login} is already used by ${taken.name}. Choose another, or edit that person.`,
      )
      return
    }
    if (kind === 'hours' && !form.has('days')) {
      setError('Tick at least one working day.')
      return
    }
    if (kind === 'capture' && !form.has('grades')) {
      setError('Tick at least one class.')
      return
    }
    if (kind === 'rule' && !form.has('pool')) {
      setError('Tick at least one counsellor for the pool.')
      return
    }
    const cmd = toCommand(form, modal, crm, dealStage)
    setBusy(true)
    try {
      if (await send(cmd, notice(cmd.action))) close()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const counsellors = leadOwners(crm.team).filter((u) => u.active)
  const agents = (
    <label>
      Assigned to
      <Select
        name="owner"
        defaultValue={owner}
        required
        options={crm.team
          .filter((u) => counsellors.includes(u) || (u.active && kind === 'task' && u.contractor))
          .map((u) => ({ value: u.login, label: u.name }))}
      />
    </label>
  )
  const check = (key: string, label: string, enabled?: boolean) => (
    <label className="check full">
      <Checkbox name={key} defaultChecked={enabled} />
      {label}
    </label>
  )

  return {
    kind,
    data,
    crm,
    person,
    org,
    deal,
    task,
    rule,
    stageTask,
    member,
    counsellors,
    modal,
    staff,
    template,
    pref,
    messageRule,
    busy,
    error,
    dealStage,
    setDealStage,
    lead,
    agents,
    check,
    submit,
  }
}
export type EditorModel = ReturnType<typeof useEditor>
