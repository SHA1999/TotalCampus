import {
  Banknote,
  BookOpen,
  CalendarDays,
  ClipboardList,
  Clock3,
  GraduationCap,
  Inbox,
} from 'lucide-react'
import { money } from '../../lib/format'
import { Sparkline } from '../admissions/EnquiryDetails'
import type { RecordsModel } from './useRecords'

export function RecordSummary({ model }: { model: RecordsModel }) {
  const { section, admissions, follow, summary, totals, data, reset, stage, setStage } = model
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
      {!admissions && (
        <div className="banner">
          <span className="metric-icon">
            {follow ? <Clock3 /> : section === 'Fees' ? <Banknote /> : <BookOpen />}
          </span>
          <div>
            <b>
              {follow
                ? data.waiting.followUps + ' due or overdue'
                : !totals
                  ? loading
                  : section === 'Fees'
                    ? money(totals.unpaidFees ?? 0) + ' outstanding'
                    : totals.courses + ' active courses'}
            </b>
            <p>
              {follow
                ? 'Open a lead to update the follow-up date or stage.'
                : section === 'Fees'
                  ? 'Admission fees only. Payments are simulated.'
                  : 'Each class includes one sample maths lesson.'}
            </p>
          </div>
        </div>
      )}
    </>
  )
}
