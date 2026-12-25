import type { ReactNode } from 'react'
import { CalendarDays, ClipboardCheck, Wallet } from 'lucide-react'
import type { FamilyChild, FamilyRecord, Notice } from '@campus/contracts'
import { NoticeBoardList } from '@campus/workspace/features/notices/NoticeBoard'
import { exactMoney, pretty } from '@campus/workspace/lib/format'

export function OverviewView({
  record,
  child,
  today,
  notices,
}: {
  record: FamilyRecord
  child: FamilyChild
  today: string
  notices: Notice[]
}) {
  const mark = record.attendance.find((x) => x.day === today)
  const due = record.bills.reduce((sum, bill) => sum + bill.outstanding, 0)
  const unpaid = record.bills.filter((bill) => bill.outstanding > 0)
  const next = unpaid.map((bill) => bill.due).sort()[0]
  const paper = record.papers[0]
  const metrics = [
    {
      Icon: ClipboardCheck,
      label: 'Attendance',
      value: record.percent === null ? 'Not marked yet' : record.percent + '%',
      note: mark ? 'Today: ' + mark.status : 'Not marked today',
    },
    {
      Icon: Wallet,
      label: 'Fees to pay',
      value: exactMoney(due),
      note: next ? (next < today ? 'Overdue since ' : 'Due ') + pretty(next, true) : 'Nothing due',
    },
    {
      Icon: CalendarDays,
      label: 'Next exam',
      value: paper ? paper.subject : 'None planned',
      note: paper ? `${pretty(paper.held, true)}, ${paper.starts}` : '',
    },
  ]
  const contact = (place: FamilyRecord['services'][number]) =>
    [place.contact, place.phone].filter(Boolean).join(', ')
  return (
    <>
      <div className="metrics portal-metrics">
        {metrics.map(({ Icon, label, value, note }, i) => (
          <div className={'metric m' + i} key={label}>
            <div>
              <span className="metric-icon">
                <Icon size={16} />
              </span>
              {label}
            </div>
            <div>
              <b>{value}</b>
            </div>
            <small>{note}</small>
          </div>
        ))}
      </div>
      {notices.length > 0 && (
        <div className="portal-notices">
          <NoticeBoardList notices={notices} />
        </div>
      )}
      <section className="panel" aria-label="Transport and hostel">
        <div className="finance-heading">
          <h2>Transport and hostel</h2>
        </div>
        {!record.services.length && (
          <p className="finance-empty">{child.name} has no bus or hostel place.</p>
        )}
        {record.services.map((place) => (
          <Facts
            key={place.kind}
            rows={
              place.kind === 'Transport'
                ? [
                    ['Bus route', place.name],
                    ['Vehicle', place.place],
                    ['Stop', place.stop?.name],
                    ['Pickup', place.stop?.pickup],
                    ['Drop', place.stop?.drop],
                    ['Driver', contact(place)],
                  ]
                : [
                    ['Hostel room', place.name],
                    ['Building', place.place],
                    ['Warden', contact(place)],
                  ]
            }
          />
        ))}
      </section>
    </>
  )
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="portal-facts">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  )
}
