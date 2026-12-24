import { leadOwners, type Command, type CRMRecords } from '@campus/contracts'
import type { CRMData } from '../records'
import { Select, Checkbox } from '@campus/ui'
import { useState, type FormEvent } from 'react'
import { Refused, request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { Modal, Send } from './types'
import { toCommand } from './toCommand'
import { mergeRecord } from './mergeRecord'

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
  const { token } = useWorkspace()
  // The records as they were when the dialog opened, because that is what its fields show. A list that
  // loads again behind the dialog must not lend its newer version number to an older copy.
  const [crm] = useState(data.crm)
  const { kind, key } = modal
  const person = crm.contacts.find((x) => x.id === key)
  const org = crm.orgs.find((x) => x.id === key)
  const deal = crm.deals.find((x) => x.id === key)
  const visit = crm.visits.find((x) => x.id === key)
  const task = crm.tasks.find((x) => x.id === key)
  const rule = crm.rules.find((x) => x.id === key)
  const stageTask = crm.stageTasks.find((x) => x.id === key)
  const member = crm.availability.find((x) => x.login === key)
  const staff = crm.team.find((x) => x.login === key)
  const template = crm.templates.find((x) => x.id === key)
  const pref = crm.connections.find((x) => x.provider === key)
  const messageRule = crm.messaging.rules.find((x) => x.kind === key)
  // The record, or the owner of a lead, as someone else saved it while this dialog was open.
  const [latest, setLatest] = useState<Record<string, unknown>>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dealStage, setDealStage] = useState<string>(deal?.stage || 'Qualified')
  const lead = deal?.lead || task?.lead || visit?.lead || modal.lead || modal.leads?.[0]
  const owner =
    person?.owner || task?.owner || crm.contacts.find((x) => x.lead === lead)?.owner || crm.login
  // The record this dialog edits that hangs on a lead, so two people's changes can be joined.
  const shared = (from: Pick<CRMRecords, 'contacts' | 'deals' | 'tasks' | 'visits'>) => {
    const list = {
      contact: from.contacts,
      deal: from.deals,
      task: from.tasks,
      visit: from.visits,
    }[kind as string] as { id: string }[] | undefined
    return kind === 'reassign'
      ? from.contacts.find((x) => x.lead === lead)
      : list?.find((x) => key && x.id === key)
  }
  const mine = shared(crm) as Record<string, unknown> | undefined
  // Joins this edit with the one someone else saved first. Asks when both changed the same field.
  const join = async (cmd: Command, before: Record<string, unknown>) => {
    const from = String(mine?.lead ?? '')
    if (!from || !mine) return
    const now = shared(await request<CRMRecords>('crm/records?view=leads&leads=' + from, token)) as
      Record<string, unknown> | undefined
    const count = 'version' in before ? 'version' : 'revision'
    if (!now || now[count] === before[count]) return
    setLatest(now)
    if (cmd.action === 'reassign') return
    const { merged, both } = mergeRecord(cmd, mine, now)
    if (both.length)
      throw Error(
        `Someone else also changed the ${both.join(' and ')} while you were editing. What you typed is still here. Save again to use yours, or Cancel to keep theirs.`,
      )
    return merged
  }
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
    let cmd = toCommand(form, modal, crm, dealStage)
    if (cmd.action === 'reassign' && cmd.leads.length === 1)
      cmd = { ...cmd, from: String((latest ?? mine)?.owner ?? '') || undefined }
    else if (latest && mine) cmd = mergeRecord(cmd, mine, latest).merged
    setBusy(true)
    try {
      try {
        await send(cmd, notice(cmd.action))
      } catch (e) {
        const before = latest ?? mine
        if (!before || !(e instanceof Refused) || e.status !== 409) throw e
        const joined = await join(cmd, before)
        if (!joined) throw e
        await send(joined, notice(cmd.action))
      }
      close()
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
