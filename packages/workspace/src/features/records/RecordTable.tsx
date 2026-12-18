import { ChevronRight } from 'lucide-react'
import { Avatar } from '@campus/ui'
import { pretty, money } from '../../lib/format'
import { StageBadge, Source, DateText } from '../admissions/EnquiryDetails'
import type { RecordsModel } from './useRecords'

export function RecordTable({ model }: { model: RecordsModel }) {
  const {
    permissions,
    section,
    roster,
    setEditing,
    list,
    learning,
    setLesson,
    entry,
    setPaying,
    start,
    count,
    people,
  } = model
  return (
    <div className="table-wrap">
      <table className={roster ? 'roster' : undefined}>
        <thead>
          <tr>
            {(roster
              ? [
                  'Student',
                  'Class',
                  'Enrolled',
                  section === 'Fees' ? 'Fee amount' : 'Course',
                  section === 'Fees' ? 'Payment' : learning ? 'Progress' : 'Access',
                  '',
                ]
              : ['Student', 'Class', 'Guardian', 'Source', 'Stage', 'Follow-up', '']
            ).map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {roster
            ? people.slice(start, start + count).map((s) => (
                <tr
                  key={s.id}
                  onClick={() => (learning ? setLesson(s) : s.enquiryId && setEditing(entry(s)))}
                >
                  <td>
                    <button className="person" disabled={!learning && !s.enquiryId}>
                      <Avatar name={s.student} />
                      <span>
                        {s.student}
                        <small>{s.admissionNo}</small>
                      </span>
                    </button>
                  </td>
                  <td>Class {s.grade}</td>
                  <td>{pretty(s.enrolled, true)}</td>
                  <td>{section === 'Fees' ? money(s.amount!) : s.course}</td>
                  <td>
                    <span
                      className={
                        'badge ' +
                        (section === 'Fees' && !s.paid
                          ? 's2'
                          : learning && !s.lessonComplete
                            ? 's0'
                            : 's4')
                      }
                    >
                      <i />
                      {section === 'Fees'
                        ? s.paid
                          ? 'Paid'
                          : 'Due'
                        : learning
                          ? s.lessonComplete
                            ? 'Completed'
                            : 'Assigned'
                          : 'Active'}
                    </span>
                  </td>
                  <td>
                    {learning ? (
                      <button className="text-action">
                        {s.lessonComplete ? 'Review lesson' : 'Open lesson'}
                      </button>
                    ) : section === 'Fees' && permissions.payment && !s.paid ? (
                      <button
                        className="text-action"
                        onClick={(ev) => {
                          ev.stopPropagation()
                          setPaying(s)
                        }}
                      >
                        Record payment
                      </button>
                    ) : (
                      s.enquiryId && <ChevronRight size={17} />
                    )}
                  </td>
                </tr>
              ))
            : list.slice(start, start + count).map((e) => (
                <tr key={e.id} onClick={() => setEditing(e)}>
                  <td>
                    <button className="person">
                      <Avatar name={e.student} />
                      {e.student}
                    </button>
                  </td>
                  <td>Class {e.grade}</td>
                  <td>
                    <span className="guardian">
                      {e.guardian}
                      {e.phone && (
                        <small>
                          +91 {e.phone.slice(0, 5)} {e.phone.slice(5)}
                        </small>
                      )}
                      {e.email && (
                        <small className="lead-email" title={e.email}>
                          {e.email}
                        </small>
                      )}
                    </span>
                  </td>
                  <td>
                    <Source source={e.source} />
                  </td>
                  <td>
                    <StageBadge stage={e.stage} />
                  </td>
                  <td>
                    <DateText entry={e} />
                  </td>
                  <td>
                    <ChevronRight size={17} />
                  </td>
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  )
}
