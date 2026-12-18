import { Select, Checkbox } from '@campus/ui'
import { useState, type FormEvent } from 'react'
import { type Workspace } from '@campus/contracts'
import { Modal, Send } from './types'
import { toCommand } from './toCommand'

export function useEditor({
  data,
  modal,
  send,
  close,
}: {
  data: Workspace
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
    const form = new FormData(e.currentTarget)
    if (kind === 'staff' && !form.has('roles')) {
      setError('Choose at least one app role.')
      return
    }
    const cmd = toCommand(form, modal, crm, dealStage)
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
      <Select
        name="owner"
        defaultValue={owner}
        required
        options={crm.team
          .filter((u) => u.active && (u.role !== 'Viewer' || (kind === 'task' && u.contractor)))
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
    staff,
    template,
    pref,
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
