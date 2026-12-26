import { classLabel, mailWords, type Interaction } from '@campus/contracts'
import { PersonAvatar } from '@campus/workspace/features/photos/Photos'
import { StageBadge } from '@campus/workspace/features/admissions/EnquiryDetails'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { Props } from './types'
import { Thread } from './Thread'
import { isNewEmail } from '../format'

const preview = (i: Interaction) =>
  (i.channel === 'Email' && i.direction === 'Inbound' ? mailWords(i.body, i.subject) : i.body) ||
  i.channel

export function Inbox(
  props: Props & {
    lead: string
    // The conversations to list, latest first.
    ids: string[]
    total: number
    more?: () => void
    // Whether the chosen conversation has loaded.
    opened: boolean
    select: (lead: string) => void
    initial?: 'Call'
  },
) {
  const { data, lead, select, ids, total, more, opened } = props
  const recent = new Map(
    data.crm.log
      .slice()
      .reverse()
      .map((i) => [i.lead, i]),
  )
  const unopened = new Set(data.crm.log.filter(isNewEmail).map((i) => i.lead))
  const leads = new Map(data.enquiries.map((e) => [e.id, e]))
  const list = ids.flatMap((id) => leads.get(id) ?? [])
  const contacts = new Map(data.crm.contacts.map((c) => [c.lead, 'contact:' + c.id]))
  return (
    <div className="inbox-grid panel">
      <div className="thread-list">
        {list.map((e) => (
          <button key={e.id} aria-pressed={lead === e.id} onClick={() => select(e.id)}>
            <PersonAvatar name={e.guardian} who={contacts.get(e.id)} />
            <span>
              <b>{e.guardian}</b>
              {unopened.has(e.id) && <span className="new-email">New email</span>}
              <small>
                {e.student} · {classLabel(e.grade)}
              </small>
              {recent.has(e.id) ? (
                <small>{preview(recent.get(e.id)!)}</small>
              ) : (
                <StageBadge stage={e.stage} won={e.won} />
              )}
            </span>
          </button>
        ))}
        {!list.length && <p className="blank">No matching leads</p>}
        {total > list.length &&
          (more ? (
            <button className="text-action more" onClick={more}>
              Show more of {total}
            </button>
          ) : (
            <p className="blank">Search to find older conversations.</p>
          ))}
      </div>
      {lead && (opened ? <Thread key={lead} {...props} /> : <LoadingPanel />)}
    </div>
  )
}
