import { ChevronRight } from 'lucide-react'
import { classLabel } from '@campus/contracts'
import { Checkbox } from '@campus/ui'
import { PersonAvatar } from '../photos/Photos'
import { pretty, money } from '../../lib/format'
import { StageBadge, Source, DateText } from '../admissions/EnquiryDetails'
import type { RecordsModel } from './useRecords'

export type Selection = { ids: Set<string>; toggle: (ids: string[], on: boolean) => void }
export function RecordTable({ model, selection }: { model: RecordsModel; selection?: Selection }) {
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
  const sel = roster ? undefined : selection
  const page = list.slice(start, start + count)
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
            ).map((c, i) => (
              <th key={c} className={i === 0 && sel ? 'with-select' : undefined}>
                {i === 0 && sel && (
                  <Checkbox
                    aria-label="Select all leads on this page"
                    checked={page.length > 0 && page.every((e) => sel.ids.has(e.id))}
                    onCheckedChange={(on) =>
                      sel.toggle(
                        page.map((e) => e.id),
                        on === true,
                      )
                    }
                  />
                )}
                {c}
              </th>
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
                      <PersonAvatar name={s.student} who={'enrolment:' + s.id} />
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
            : page.map((e) => (
                <tr key={e.id} onClick={() => setEditing(e)}>
                  <td className={sel ? 'with-select' : undefined}>
                    {sel && (
                      <Checkbox
                        aria-label={'Select ' + e.student}
                        checked={sel.ids.has(e.id)}
                        onClick={(ev) => ev.stopPropagation()}
                        onCheckedChange={(on) => sel.toggle([e.id], on === true)}
                      />
                    )}
                    <button className="person">
                      <PersonAvatar name={e.student} who={'lead:' + e.id} />
                      {e.student}
                    </button>
                  </td>
                  <td>{classLabel(e.grade)}</td>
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
