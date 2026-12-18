import { useEffect, useState, useRef, type ReactNode } from 'react'
import { Plus, MessageCircle } from 'lucide-react'
import { type Command } from '@campus/contracts'
import { Button } from '@campus/ui'
import { request } from '@campus/api-client'
import { Modal } from '@/features/crm/editor/types'
import { leadName, operator, deadline } from '@/features/crm/format'
import { crmPages } from '@/layouts/navigation'
import { useWorkspace } from '@/layouts/workspace'

export function useCRM(page: (typeof crmPages)[number]) {
  const { data, token, refresh, inboxLead: initial } = useWorkspace()
  const { crm } = data
  const admin = crm.role === 'Admin',
    write = crm.role !== 'Viewer'
  const [modal, setModal] = useState<Modal>(),
    [query, setQuery] = useState(''),
    [notice, setNotice] = useState(''),
    [failure, setFailure] = useState('')
  const [tab, setTab] = useState(
    page === 'Contacts'
      ? 'People'
      : page === 'CRM settings'
        ? 'Connectors'
        : page === 'Tasks'
          ? 'Open'
          : 'All',
  )
  const [focus, setFocus] = useState(initial || crm.log[0]?.lead || data.enquiries[0]?.id || '')
  const [linked, setLinked] = useState<'Call' | 'Email' | undefined>()
  const [filter, setFilter] = useState('All owners')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const send = async (cmd: Command, msg?: string) => {
    if (pending.current) throw Error('A change is being saved. Try again in a moment.')
    pending.current = true
    setBusy(true)
    setFailure('')
    try {
      await request('crm', token, cmd)
      await refresh()
      if (msg) setNotice(msg)
      return true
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
  useEffect(() => {
    if (!polling) return
    const poll = setInterval(() => {
      if (!document.hidden && !pending.current) void refresh()
    }, 10000)
    return () => clearInterval(poll)
  }, [polling, refresh])
  const name = (lead: string) => leadName(data, lead)
  const owner = (id: string) => operator(data, id)
  const go = (id: string, call = false) => {
    setFocus(id)
    setLinked(call ? 'Call' : 'Email')
    setQuery('')
  }
  const who = (id: string) => filter === 'All owners' || filter === id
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
  const remove = (cmd: Command) => (
    <button
      className="text-action danger"
      onClick={() => {
        if (confirm('Remove this item?')) action(cmd, 'Removed')
      }}
    >
      Remove
    </button>
  )
  const group = (rows: ReactNode[], empty = 'No matching records') => (
    <section className="panel stack">
      {rows.length ? rows : <div className="blank">{empty}</div>}
    </section>
  )
  const inbound = crm.log.find(
    (i) => i.status === 'Incoming' && Date.now() - Date.parse(i.created) < 120000,
  )
  const call = crm.log.find(
    (l) =>
      l.channel === 'Call' && ['Connected', 'Ringing'].includes(l.status) && l.actor === crm.login,
  )
  const extra = page === 'CRM settings' && admin
  const sub = linked ? 'Inbox' : page
  const count = crm.contacts.filter((c) => c.lead && deadline(c).startsWith('Overdue')).length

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
    busy,
    send,
    action,
    name,
    owner,
    go,
    who,
    add,
    edit,
    open,
    remove,
    group,
    inbound,
    call,
    extra,
    sub,
    count,
  }
}
export type CRMModel = ReturnType<typeof useCRM>
