import { Avatar } from '@campus/ui'
import { StageBadge } from '@/features/admissions/EnquiryDetails'
import { Props } from '@/features/crm/inbox/types'
import { Thread } from '@/features/crm/inbox/Thread'

export function Inbox(
  props: Props & { lead: string; select: (lead: string) => void; initial?: 'Call'; query: string },
) {
  const { data, lead, select, query } = props
  const recent = new Map(
    data.crm.log
      .slice()
      .reverse()
      .map((i) => [i.lead, i]),
  )
  const list = data.enquiries
    .filter((e) =>
      [e.student, e.guardian, e.phone, recent.get(e.id)?.body]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      (recent.get(b.id)?.created || '').localeCompare(recent.get(a.id)?.created || ''),
    )
  return (
    <div className="inbox-grid panel">
      <div className="thread-list">
        {list.map((e) => (
          <button key={e.id} aria-pressed={lead === e.id} onClick={() => select(e.id)}>
            <Avatar name={e.guardian} />
            <span>
              <b>{e.guardian}</b>
              <small>
                {e.student} · Class {e.grade}
              </small>
              {recent.has(e.id) ? (
                <small>{recent.get(e.id)?.body || recent.get(e.id)?.channel}</small>
              ) : (
                <StageBadge stage={e.stage} />
              )}
            </span>
          </button>
        ))}
        {!list.length && <p className="blank">No matching enquiries</p>}
      </div>
      {lead && <Thread key={lead} {...props} />}
    </div>
  )
}
