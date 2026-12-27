import { useCallback, useEffect, useMemo, useState, useRef, type ReactNode } from 'react'
import { Plus, MessageCircle } from 'lucide-react'
import { toQuery, type Command, type CRMRecords } from '@campus/contracts'
import { Button, Pagination, useConfirmation } from '@campus/ui'
import { Refused, request } from '@campus/api-client'
import { Modal } from './editor/types'
import { leadName, operator } from './format'
import { combine } from './records'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useQuery, useSettled } from '@campus/workspace/lib/useQuery'
import { crmPages } from '@campus/workspace/layouts/navigation'
import { useFollow } from '@campus/workspace/lib/useFollow'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

const views = {
  Inbox: 'inbox',
  // Support has its own page and loads its own list.
  Support: 'settings',
  Contacts: 'people',
  Deals: 'deals',
  Tasks: 'tasks',
  Calls: 'calls',
  Reports: 'settings',
  'CRM settings': 'settings',
} as const
const every = 'All owners'

// "record" is the lead a page is about. Such a page has no list of its own.
export function useCRM(page: (typeof crmPages)[number], team = false, record?: string) {
  const { data: workspace, token, refresh, version, inboxLead: initial } = useWorkspace()
  const admin = workspace.permissions.crmAdmin,
    write = workspace.crm.role !== 'Viewer'
  const [modal, setModal] = useState<Modal>(),
    [query, setQuery] = useState(''),
    [notice, setNotice] = useState(''),
    [failure, setFailure] = useState('')
  const [tab, setTab] = useState(
    team
      ? 'Team'
      : page === 'Contacts'
        ? 'People'
        : page === 'CRM settings'
          ? 'Connectors'
          : page === 'Tasks'
            ? 'Open'
            : 'All',
  )
  const [chosen, setFocus] = useState(initial || '')
  const [linked, setLinked] = useState<'Call' | 'Email' | undefined>()
  const [filter, setFilter] = useState(every)
  const sub = linked ? 'Inbox' : page
  const search = useSettled(query)
  const [at, setAt] = useState(0)
  // Lists without page numbers grow instead.
  const [size, setSize] = useState(50)
  useEffect(() => {
    setAt(0)
    setSize(50)
  }, [sub, tab, search, filter])
  const view =
    sub !== 'Contacts' || tab === 'People'
      ? views[sub]
      : tab === 'Organisations'
        ? 'organisations'
        : 'duplicates'
  const list = useQuery<CRMRecords>(
    record === undefined
      ? 'crm/records' +
          toQuery({
            view,
            q: search,
            // Messages that need sending have their own list.
            tab: (sub === 'Tasks' && tab !== 'Needs sending') || sub === 'Calls' ? tab : undefined,
            owner: filter === every || view === 'inbox' || view === 'settings' ? undefined : filter,
            page: at,
            size,
          })
      : undefined,
    version,
  )
  // While another list loads, the rows of the last one do not belong on the screen.
  const found = list.data?.view === view ? list.data : undefined
  // The inbox opens on the latest conversation and stays there. A family that writes in later
  // must not take the place of the one a counsellor is typing to.
  const latest = sub === 'Inbox' ? found?.ids[0] : undefined
  useEffect(() => {
    if (!record && !chosen && latest) setFocus(latest)
  }, [record, chosen, latest])
  const focus = record ?? (chosen || (latest ?? ''))
  const lead = useQuery<CRMRecords>(
    focus && (record || sub === 'Inbox') ? 'crm/records?view=leads&leads=' + focus : undefined,
    version,
  )
  const opened = lead.data?.ids[0] === focus ? lead.data : undefined
  const data = useMemo(() => combine(workspace, found, opened), [workspace, found, opened])
  const { crm } = data
  const reload = useCallback(
    () => Promise.all([list.reload(), lead.reload()]),
    [list.reload, lead.reload],
  )
  const [period, setPeriod] = useState('all')
  // Academic years found on leads, offered as report periods.
  const [years, setYears] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  // `also` loads what the screen shows besides its own list.
  const send = async (
    cmd: Command,
    msg?: string | ((result: unknown) => string),
    also?: () => Promise<unknown>,
  ) => {
    if (pending.current) throw Error('A change is being saved. Try again in a moment.')
    pending.current = true
    setBusy(true)
    setFailure('')
    try {
      const result = await request('crm', token, cmd)
      // The dialog closes on the saved records, not on the ones from before. They load side by side.
      await Promise.all([refresh(), reload(), also?.()])
      if (msg) setNotice(typeof msg === 'function' ? msg(result) : msg)
      return true
    } catch (err) {
      // Someone else got there first, so show what they saved.
      if (err instanceof Refused && err.status === 409) {
        await Promise.all([refresh(), reload(), also?.()])
      }
      throw err
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  function action(cmd: Command, msg?: string) {
    void send(cmd, msg).catch((e) => setFailure(e.message))
  }
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])
  const polling = crm.connections.some((c) => c.live)
  // A message leaves in the background a moment after it is saved, so its status is watched until then.
  const sending = crm.log.some(
    (i) =>
      (i.status === 'Queued' || i.status === 'Sending') &&
      Date.now() - Date.parse(i.created) < 120000,
  )
  const follow = useCallback(() => (pending.current ? Promise.resolve() : reload()), [reload])
  useFollow(sending, follow, polling ? 10000 : undefined)
  const name = (lead: string) => leadName(data, lead)
  const owner = (id: string) => operator(data, id)
  const go = (id: string, call = false) => {
    setFocus(id)
    setLinked(call ? 'Call' : 'Email')
    setQuery('')
  }
  const add = (kind: Modal['kind'], label: string) => (
    <Button onClick={() => setModal({ kind })}>
      <Plus size={16} />
      {label}
    </Button>
  )
  const edit = (m: Modal, label = 'Edit') =>
    write && (
      <button className="text-action" onClick={() => setModal(m)}>
        {label}
      </button>
    )
  const open = (lead: string) => (
    <button className="text-action" onClick={() => go(lead)}>
      <MessageCircle size={15} />
      Open inbox
    </button>
  )
  const { ask, confirmation } = useConfirmation()
  const remove = (cmd: Command) => (
    <button
      className="text-action danger"
      onClick={async () => {
        const item =
          cmd.action === 'removeTemplate'
            ? 'template'
            : cmd.action === 'removeStageTask'
              ? 'stage automation'
              : cmd.action === 'removeEnquiryAnswer'
                ? 'answer'
                : cmd.action === 'removeCampaign'
                  ? 'campaign'
                  : cmd.action === 'removeSequence'
                    ? 'sequence'
                    : 'assignment rule'
        if (
          await ask({
            title: 'Remove ' + item + '?',
            description: 'This ' + item + ' will no longer be available to your team.',
            action: 'Remove',
            destructive: true,
          })
        )
          action(cmd, 'Removed')
      }}
    >
      Remove
    </button>
  )
  // Long lists show 50 rows at a time.
  const [shown, setShown] = useState(50)
  useEffect(() => setShown(50), [tab, query])
  const group = (rows: ReactNode[], empty = 'No matching records') => (
    <section className="panel stack">
      {rows.length ? rows.slice(0, shown) : <div className="blank">{empty}</div>}
      {rows.length > shown && (
        <button className="text-action more" onClick={() => setShown((n) => n + 50)}>
          Show {Math.min(50, rows.length - shown)} more of {rows.length - shown}
        </button>
      )}
    </section>
  )
  // Rows of the list the server sent, in its order.
  const rows = useCallback(
    <T extends { id: string }>(from: T[]) => {
      const byId = new Map(from.map((row) => [row.id, row]))
      return (found?.ids ?? []).flatMap((id) => byId.get(id) ?? [])
    },
    [found],
  )
  const total = found?.total ?? 0
  const last = Math.max(0, Math.ceil(total / size) - 1)
  useEffect(() => {
    if (found && at > last) setAt(last)
  }, [found, at, last])
  const paged = (items: ReactNode[], empty?: string) =>
    !found ? (
      !list.error && <LoadingPanel />
    ) : (
      <section className="panel stack">
        {items.length ? items : <div className="blank">{empty ?? 'No matching records'}</div>}
        {total > size && (
          <Pagination
            {...{ total, last, count: size, start: Math.min(at, last) * size }}
            page={at}
            setPage={setAt}
          />
        )}
      </section>
    )
  const more = size < 500 ? () => setSize((n) => Math.min(500, n + 50)) : undefined
  const inbound = crm.log.find(
    (i) => i.status === 'Incoming' && Date.now() - Date.parse(i.created) < 120000,
  )
  const call = crm.log.find(
    (l) =>
      l.channel === 'Call' && ['Connected', 'Ringing'].includes(l.status) && l.actor === crm.login,
  )
  const extra = page === 'CRM settings' && admin

  return {
    page,
    data,
    token,
    refresh,
    crm,
    admin,
    write,
    modal,
    setModal,
    query,
    setQuery,
    notice,
    setNotice,
    failure,
    setFailure,
    tab,
    setTab,
    focus,
    setFocus,
    linked,
    setLinked,
    filter,
    setFilter,
    period,
    setPeriod,
    years,
    setYears,
    busy,
    send,
    action,
    name,
    owner,
    go,
    add,
    edit,
    open,
    remove,
    confirmation,
    group,
    inbound,
    call,
    extra,
    sub,
    counts: found?.counts ?? {},
    amounts: found?.amounts ?? {},
    loaded: !!found,
    loading: list.loading || query.trim() !== search,
    ids: found?.ids ?? [],
    total,
    opened: !!opened,
    loadError: list.error || lead.error,
    rows,
    paged,
    more,
  }
}
export type CRMModel = ReturnType<typeof useCRM>
