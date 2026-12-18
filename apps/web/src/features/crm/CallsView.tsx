import { PhoneIncoming, PhoneOutgoing } from 'lucide-react'
import { stamp, contains } from '@/features/crm/format'
import { Recording } from '@/features/crm/inbox/Recording'
import type { CRMModel } from '@/features/crm/useCRM'

export function CallsView({ model }: { model: CRMModel }) {
  const { data, token, crm, query, tab, send, name, open, group } = model
  return group(
    crm.log
      .filter(
        (item) =>
          item.channel === 'Call' &&
          contains(name(item.lead) + ' ' + item.provider + ' ' + item.destination, query) &&
          (tab === 'All' ||
            tab === item.direction ||
            tab === item.status ||
            (tab === 'Recordings' && crm.media.some((f) => f.call_id === item.id))),
      )
      .map((item) => (
        <div key={item.id} className="entry">
          {item.direction === 'Inbound' ? <PhoneIncoming size={19} /> : <PhoneOutgoing size={19} />}
          <div className="cell">
            <b>{name(item.lead)}</b>
            <small>
              +91 {item.destination} · {item.provider}
            </small>
            <small>
              {stamp(item.created)} · {item.seconds}s
            </small>
            {item.body && <p>{item.body}</p>}
          </div>
          <span className="badge s1">{item.status}</span>
          <Recording {...{ item, data, token, send }} />
          {open(item.lead)}
        </div>
      )),
    'No calls here. Start a call from Contacts or the Inbox.',
  )
}
