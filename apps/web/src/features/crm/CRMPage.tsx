'use client'
import { PhoneIncoming } from 'lucide-react'
import { CallPopup } from '@/features/crm/inbox/CallPopup'
import { Inbox as ConversationInbox } from '@/features/crm/inbox/Inbox'
import { Reports } from '@/features/crm/Reports'
import { crmPages } from '@/layouts/navigation'
import { CRMEditor } from '@/features/crm/editor/CRMEditor'
import { useCRM } from '@/features/crm/useCRM'
import { CRMHeader } from '@/features/crm/CRMHeader'
import { CRMFilters } from '@/features/crm/CRMFilters'
import { ContactsView } from '@/features/crm/ContactsView'
import { TasksView } from '@/features/crm/TasksView'
import { DealsView } from '@/features/crm/DealsView'
import { CallsView } from '@/features/crm/CallsView'
import { SettingsView } from '@/features/crm/SettingsView'

export function CRMPage({ page }: { page: (typeof crmPages)[number] }) {
  const model = useCRM(page)
  const {
    sub,
    data,
    token,
    send,
    setModal,
    focus,
    setFocus,
    query,
    linked,
    modal,
    inbound,
    go,
    name,
    call,
    notice,
  } = model
  return (
    <section className="crm">
      <CRMHeader model={model} />
      <CRMFilters model={model} />
      {sub === 'Inbox' && (
        <ConversationInbox
          {...{
            data,
            token,
            send,
            edit: setModal,
            lead: focus,
            select: setFocus,
            query,
            initial: linked === 'Call' ? 'Call' : undefined,
          }}
        />
      )}
      {sub === 'Reports' && <Reports data={data} />}
      {sub === 'Contacts' && <ContactsView model={model} />}
      {sub === 'Tasks' && <TasksView model={model} />}
      {sub === 'Deals' && <DealsView model={model} />}
      {sub === 'Calls' && <CallsView model={model} />}
      {sub === 'CRM settings' && <SettingsView model={model} />}
      {modal && <CRMEditor {...{ modal, data, send, close: () => setModal(undefined) }} />}
      {inbound && (
        <button className="toast" onClick={() => go(inbound.lead)}>
          <PhoneIncoming size={18} />
          Incoming call · {name(inbound.lead)} · Open enquiry
        </button>
      )}
      {call && <CallPopup key={call.id} {...{ item: call, data, send }} />}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </section>
  )
}
