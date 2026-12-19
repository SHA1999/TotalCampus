import NextLink from 'next/link'
import type { LearnerSubject } from '@campus/contracts'
import { short } from '@campus/ui'
import type { Link } from '../shared/Frame'
import { nextLabel } from '../shared/time'

export function Progress({
  subject: x,
}: {
  subject: Pick<LearnerSubject, 'subject' | 'lessons' | 'finished'>
}) {
  if (!x.lessons) return <small>No lessons yet</small>
  return (
    <>
      <progress value={x.finished} max={x.lessons} aria-label={x.subject + ' lessons finished'} />
      <small>
        {x.finished} of {x.lessons} lessons finished
      </small>
    </>
  )
}

export function SubjectGrid({
  subjects,
  today,
  link,
}: {
  subjects: LearnerSubject[]
  today: string
  link: Link
}) {
  if (!subjects.length)
    return (
      <section className="panel" aria-label="Subjects">
        <p className="finance-empty">
          No subjects yet. They appear here when the school sets the class timetable.
        </p>
      </section>
    )
  return (
    <section aria-labelledby="subjects-title">
      <h2 className="lms-title" id="subjects-title">
        Subjects
      </h2>
      <div className="lms-cards">
        {subjects.map((x, i) => (
          <NextLink
            className="panel lms-card"
            key={x.subjectId}
            href={link('classes', { subject: x.subjectId })}
          >
            <span className={`avatar tone${i % 6}`} aria-hidden>
              {short(x.subject)}
            </span>
            <strong>{x.subject}</strong>
            <span>{x.teachers.join(', ') || 'Teacher not set'}</span>
            <Progress subject={x} />
            <small className="lms-card-end">Next: {nextLabel(x.next, today)}</small>
          </NextLink>
        ))}
      </div>
    </section>
  )
}
