import { PhoneIncoming, PhoneOutgoing } from 'lucide-react'
import { openChannels, stamp } from './format'
import { Recording } from './inbox/Recording'
import type { CRMModel } from './useCRM'

export function CallsView({ model }: { model: CRMModel }) {
  const { data, token, crm, send, name, open, paged, rows } = model
  return paged(
    rows(crm.log).map((item) => (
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
    openChannels(crm).includes('Call')
      ? 'No calls here. Start a call from Contacts or the Inbox.'
      : 'No calls here. Calling is not set up yet.',
  )
}
