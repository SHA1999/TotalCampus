import { useState } from 'react'
import { Search } from 'lucide-react'
import {
  classTitle,
  type CourseCard,
  type CourseLearner,
  type CourseLearnerPage,
} from '@campus/contracts'
import { Pagination, Tabs } from '@campus/ui'
import { pretty } from '@campus/workspace/lib/format'
import { useQuery, useSettled } from '@campus/workspace/lib/useQuery'
import { Rows } from '@campus/workspace/features/forms/Rows'
import { Pending } from '../shared/Frame'

const size = 25
const tones: Record<CourseLearner['status'], string> = {
  'Not started': 's0',
  'In progress': 's2',
  Completed: 's4',
}

// How far each student is. A mandatory course lists everyone it is for, started or not.
export function Learners({ course }: { course: CourseCard }) {
  const [status, setStatus] = useState('All')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const word = useSettled(q)
  const query = new URLSearchParams({
    page: String(page),
    size: String(size),
    ...(word ? { q: word } : {}),
    ...(status === 'All' ? {} : { status }),
  })
  const { data, error, reload, loading } = useQuery<CourseLearnerPage>(
    `learning/courses/${course.id}/learners?${query}`,
  )
  const waiting = course.learners - course.joined
  const facts = [
    [course.required ? 'Students' : 'Started', course.learners],
    ['Completed', course.completed],
    ['In progress', course.joined - course.completed],
    ...(course.required ? [['Not started', waiting] as const] : []),
    ...(course.due ? [['Overdue', course.overdue] as const] : []),
  ] as const
  return (
    <section className="panel" aria-label="Students" aria-busy={loading}>
      <div className="finance-heading">
        <h2>Students</h2>
        <label className="search">
          <Search size={17} />
          <input
            aria-label="Search students"
            placeholder="Search students…"
            value={q}
            maxLength={140}
            onChange={(event) => {
              setQ(event.target.value)
              setPage(0)
            }}
          />
        </label>
      </div>
      <dl className="course-facts">
        {facts.map(([name, value]) => (
          <div key={name} data-late={(name === 'Overdue' && value > 0) || undefined}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="course-facts-filter">
        <Tabs
          values={[
            'All',
            ...(course.required ? ['Not started'] : []),
            'In progress',
            'Completed',
            ...(course.due ? ['Overdue'] : []),
          ]}
          value={status}
          select={(x) => {
            setStatus(x)
            setPage(0)
          }}
        />
      </div>
      {!data ? (
        <Pending error={error} reload={reload} label="students" />
      ) : (
        <>
          {error && <div role="alert">{error}</div>}
          <Rows
            empty={
              status !== 'All' || word
                ? 'No student matches.'
                : course.required
                  ? 'No students in these classes yet.'
                  : 'Nobody has started this course yet.'
            }
            columns={[
              'Student',
              'Class',
              'Status',
              'Lessons',
              'Best test result',
              'Last opened',
              'Certificate',
            ]}
            rows={data.rows.map((x) => ({
              key: x.studentId,
              cells: [
                x.student,
                x.grade ? `${classTitle(x.grade)}${x.section ? ' ' + x.section : ''}` : 'Left',
                <span className="course-status" key="status">
                  <span className={'badge ' + tones[x.status]}>{x.status}</span>
                  {x.late && (
                    <span className="badge s5">
                      {x.status === 'Completed' ? 'Late' : 'Overdue'}
                    </span>
                  )}
                </span>,
                `${x.finished} of ${course.lessons}`,
                x.best === null ? '–' : x.best + '%',
                x.opened ? pretty(x.opened) : '–',
                x.certificate ? `${x.certificate}, ${pretty(x.completed!, true)}` : 'Not yet',
              ],
            }))}
          />
          {data.total > size && (
            <Pagination
              start={page * size}
              count={size}
              total={data.total}
              page={page}
              last={Math.ceil(data.total / size) - 1}
              setPage={setPage}
            />
          )}
        </>
      )}
    </section>
  )
}
