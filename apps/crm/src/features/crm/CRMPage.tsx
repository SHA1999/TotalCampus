'use client'
import { PhoneIncoming } from 'lucide-react'
import { crmPages } from '@campus/workspace/layouts/navigation'
import { useCRM } from './useCRM'
import { CRMHeader } from './CRMHeader'
import { CRMFilters } from './CRMFilters'
import dynamic from 'next/dynamic'
import { LoadingPanel, LoadingOverlay } from '@campus/workspace/layouts/Loading'

const CallPopup = dynamic(() => import('./inbox/CallPopup').then((m) => m.CallPopup), {
  loading: LoadingOverlay,
})
const ConversationInbox = dynamic(() => import('./inbox/Inbox').then((m) => m.Inbox), {
  loading: () => <LoadingPanel />,
})
const NewSenders = dynamic(() => import('./inbox/NewSenders').then((m) => m.NewSenders), {
  loading: () => <LoadingPanel />,
})
const Reports = dynamic(() => import('./Reports').then((m) => m.Reports), {
  loading: () => <LoadingPanel />,
})
const CRMEditor = dynamic(() => import('./editor/CRMEditor').then((m) => m.CRMEditor), {
  loading: LoadingOverlay,
})
const ContactsView = dynamic(() => import('./ContactsView').then((m) => m.ContactsView), {
  loading: () => <LoadingPanel />,
})
const TasksView = dynamic(() => import('./TasksView').then((m) => m.TasksView), {
  loading: () => <LoadingPanel />,
})
const DealsView = dynamic(() => import('./DealsView').then((m) => m.DealsView), {
  loading: () => <LoadingPanel />,
})
const CallsView = dynamic(() => import('./CallsView').then((m) => m.CallsView), {
  loading: () => <LoadingPanel />,
})
const SettingsView = dynamic(() => import('./SettingsView').then((m) => m.SettingsView), {
  loading: () => <LoadingPanel />,
})

export function CRMPage({
  page,
  team = false,
}: {
  team?: boolean
  page: (typeof crmPages)[number]
}) {
  const model = useCRM(page, team)
  const {
    sub,
    data,
    token,
    send,
    setModal,
    focus,
    setFocus,
    linked,
    modal,
    inbound,
    go,
    name,
    call,
    notice,
  } = model
  const senders = page === 'Inbox' && model.tab === 'New senders'
  return (
    <section className="crm" aria-busy={model.loading}>
      {model.confirmation}
      {team ? (
        <header className="heading">
          <div>
            <h1>Team access</h1>
            <p>Manage accounts and app roles for {data.name}.</p>
          </div>
          {model.add('staff', 'New member')}
        </header>
      ) : (
        <>
          <CRMHeader model={model} />
          <CRMFilters model={model} />
        </>
      )}
      {senders && <NewSenders model={model} />}
      {sub === 'Inbox' && !senders && !model.loaded && !model.loadError && <LoadingPanel />}
      {sub === 'Inbox' && !senders && model.loaded && (
        <ConversationInbox
          {...{
            data,
            token,
            send,
            edit: setModal,
            lead: focus,
            select: setFocus,
            ids: model.ids,
            total: model.total,
            more: model.more,
            opened: model.opened,
            initial: linked === 'Call' ? 'Call' : undefined,
          }}
        />
      )}
      {sub === 'Reports' && <Reports model={model} />}
      {sub === 'Contacts' && <ContactsView model={model} />}
      {sub === 'Tasks' && <TasksView model={model} />}
      {sub === 'Deals' && <DealsView model={model} />}
      {sub === 'Calls' && <CallsView model={model} />}
      {sub === 'CRM settings' && <SettingsView model={model} />}
      {modal && <CRMEditor {...{ modal, data, send, close: () => setModal(undefined) }} />}
      {!team && inbound && (
        <button className="toast" onClick={() => go(inbound.lead)}>
          <PhoneIncoming size={18} />
          Incoming call · {name(inbound.lead)} · Open lead
        </button>
      )}
      {!team && call && <CallPopup key={call.id} {...{ item: call, data, send }} />}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </section>
  )
}
