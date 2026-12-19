import NextLink from 'next/link'
import type { ClassCard } from '@campus/contracts'
import { classLink } from '../shared/Frame'
import { className, count, nextLabel } from '../shared/time'

export function ClassGrid({ classes, today }: { classes: ClassCard[]; today: string }) {
  if (!classes.length)
    return (
      <section className="panel" aria-label="Classes">
        <p className="finance-empty">
          No classes yet. A class appears here when the ERP timetable gives it a subject and
          teacher.
        </p>
      </section>
    )
  return (
    <section aria-labelledby="classes-title">
      <h2 className="lms-title" id="classes-title">
        Classes
      </h2>
      <div className="lms-cards">
        {classes.map((x) => (
          <NextLink className="panel lms-card" key={x.sectionId + x.subjectId} href={classLink(x)}>
            <span className={`avatar tone${x.grade % 6}`} aria-hidden>
              {x.grade}
              {x.section.slice(0, 1)}
            </span>
            <strong>{x.subject}</strong>
            <span>{className(x)}</span>
            <small>{x.teachers.join(', ') || 'Teacher not set'}</small>
            <small>
              {count(x.students, 'student')} · {count(x.lessons, 'lesson')}
            </small>
            <small className="lms-card-end">Next: {nextLabel(x.next, today)}</small>
          </NextLink>
        ))}
      </div>
    </section>
  )
}
