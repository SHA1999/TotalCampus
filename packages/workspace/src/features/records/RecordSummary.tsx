import { CalendarDays, ClipboardList, Clock3, GraduationCap, Inbox } from 'lucide-react'
import { Sparkline } from '../admissions/EnquiryDetails'
import type { RecordsModel } from './useRecords'

export function RecordSummary({ model }: { model: RecordsModel }) {
  const { admissions, follow, summary, data, reset, stage, setStage } = model
  const none = { count: 0, days: [] }
  const metrics = [
    { title: 'Total leads', group: summary?.total, value: 'All stages', Icon: ClipboardList },
    { title: 'New leads', group: summary?.stages.New, value: 'New', Icon: Inbox },
    {
      title: 'Visits scheduled',
      group: summary?.stages['Visit scheduled'],
      value: 'Visit scheduled',
      Icon: CalendarDays,
    },
    { title: 'Admitted', group: summary?.stages.Admitted, value: 'Admitted', Icon: GraduationCap },
  ]
  // Nothing is counted yet while the first answer is on its way.
  const loading = '…'

  return (
    <>
      {admissions && (
        <div className="metrics">
          {metrics.map(({ Icon, title, group, value }, i) => (
            <button
              className={'metric m' + i}
              key={title}
              onClick={() => {
                reset()
                setStage(stage === value ? 'All stages' : value)
              }}
              aria-pressed={stage === value && stage !== 'All stages'}
            >
              <div>
                <span className="metric-icon">
                  <Icon size={17} />
                </span>
                {title}
              </div>
              <div>
                <b>{summary ? (group ?? none).count : loading}</b>
                <Sparkline idx={i} days={(group ?? none).days} />
              </div>
            </button>
          ))}
        </div>
      )}
      {follow && (
        <div className="banner">
          <span className="metric-icon">
            <Clock3 />
          </span>
          <div>
            <b>{data.waiting.followUps} due or overdue</b>
            <p>Open a lead to update the follow-up date or stage.</p>
          </div>
        </div>
      )}
    </>
  )
}
