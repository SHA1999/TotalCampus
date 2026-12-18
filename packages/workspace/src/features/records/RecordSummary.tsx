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
import { useWorkspace } from '../../layouts/workspace'
import type { RecordsModel } from './useRecords'

export function RecordSummary({ model }: { model: RecordsModel }) {
  const { section, admissions, follow, waiting, extra, students, reset, stage, setStage } = model
  const { enquiries, permissions, students: rosterRows } = useWorkspace().data
  const metrics = [
    { title: 'Total leads', items: enquiries, value: 'All stages', Icon: ClipboardList },
    {
      title: 'New leads',
      items: enquiries.filter((e) => e.stage === 'New'),
      value: 'New',
      Icon: Inbox,
    },
    {
      title: 'Visits scheduled',
      items: enquiries.filter((e) => e.stage === 'Visit scheduled'),
      value: 'Visit scheduled',
      Icon: CalendarDays,
    },
    {
      title: 'Admitted',
      items: enquiries.filter((e) => e.stage === 'Admitted'),
      value: 'Admitted',
      Icon: GraduationCap,
    },
  ]

  return (
    <>
      {admissions && (
        <div className="metrics">
          {metrics.map(({ Icon, title, items, value }, i) => (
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
                <b>{items.length}</b>
                <Sparkline idx={i} list={items} />
              </div>
            </button>
          ))}
        </div>
      )}
      {!admissions && (
        <div className="banner">
          <span className="metric-icon">
            {follow ? (
              <Clock3 />
            ) : section === 'Fees' ? (
              <Banknote />
            ) : section === 'Students' ? (
              <GraduationCap />
            ) : (
              <BookOpen />
            )}
          </span>
          <div>
            <b>
              {follow
                ? waiting.length + ' due or overdue'
                : section === 'Fees'
                  ? money(extra.reduce((v, s) => v + (s.amount ?? 0), 0)) + ' outstanding'
                  : section === 'Students'
                    ? students.length + ' enrolled students'
                    : new Set(students.map((s) => s.course)).size + ' active courses'}
            </b>
            <p>
              {follow
                ? 'Open a lead to update the follow-up date or stage.'
                : section === 'Fees'
                  ? 'Admission fees only. Payments are simulated.'
                  : section === 'Students'
                    ? permissions.crmRead && rosterRows.some((row) => row.enquiryId)
                      ? 'Select a student to see the original lead.'
                      : 'Enrolled students by class and course.'
                    : 'Each class includes one sample maths lesson.'}
            </p>
          </div>
        </div>
      )}
    </>
  )
}
