import NextLink from 'next/link'
import { ArrowRight } from 'lucide-react'
import type { LearnerSubject, LearnerWork } from '@campus/contracts'
import { pretty } from '@campus/workspace/lib/format'
import type { Learner } from '../shared/Frame'
import { Ring } from '../shared/Ring'
import { addDays, count, type Now } from '../shared/time'
import { greeting } from './greeting'

const dueLabel = (due: string, today: string) =>
  due < today
    ? 'was due ' + pretty(due)
    : due === today
      ? 'due today'
      : due === addDays(today, 1)
        ? 'due tomorrow'
        : 'due ' + pretty(due)

// What to do next comes first: the work that is due soonest, then the next lesson.
export function LearnerHero({
  child,
  subjects,
  work,
  due,
  now,
  link,
}: Pick<Learner, 'child' | 'link'> & {
  subjects: LearnerSubject[]
  work: LearnerWork[]
  due: LearnerWork[]
  now: Now
}) {
  const parent = !!child.relationship
  const lessons = subjects.reduce((sum, x) => sum + x.lessons, 0)
  const finished = subjects.reduce((sum, x) => sum + x.finished, 0)
  const marked = work.filter((x) => x.marks !== null)
  const average = marked.length
    ? marked.reduce((sum, x) => sum + (x.marks! * 100) / x.maximum, 0) / marked.length
    : null
  const [soonest] = [...due].sort((a, b) => a.due.localeCompare(b.due))
  // A subject that is started comes before one that is not.
  const [reading] = subjects
    .filter((x) => x.finished < x.lessons)
    .sort((a, b) => Number(b.finished > 0) - Number(a.finished > 0))
  const next = soonest
    ? {
        title: soonest.title,
        about: `${soonest.subject} ${soonest.kind.toLowerCase()}, ${dueLabel(soonest.due, now.day)}`,
        action: soonest.kind === 'Quiz' ? 'Take the quiz' : 'Start the work',
        href: link('work', { work: soonest.id }),
      }
    : reading && {
        title: reading.subject,
        about: `${reading.finished} of ${count(reading.lessons, 'lesson')} finished`,
        action: 'Read the next lesson',
        href: link('classes', { subject: reading.subjectId }),
      }
  return (
    <section className="lms-hero lms-hero-home" aria-label="Your day">
      <div className="lms-hero-main">
        <h2>{parent ? `${child.name.split(' ')[0]}’s learning` : greeting(now, child.name)}</h2>
        <p>
          {due.length
            ? `${count(due.length, 'thing')} to hand in.`
            : 'Nothing is waiting to be handed in.'}
        </p>
        {next && (
          <div className="lms-next">
            <div>
              <small>{parent ? 'Next' : 'Do this next'}</small>
              <strong>{next.title}</strong>
              <span>{next.about}</span>
            </div>
            <NextLink className="lms-hero-button" href={next.href}>
              {parent ? 'Open' : next.action} <ArrowRight size={16} aria-hidden />
            </NextLink>
          </div>
        )}
      </div>
      <dl>
        <div>
          <dt>Lessons finished</dt>
          <dd>
            <Ring percent={lessons ? (finished * 100) / lessons : 0} size={84} />
            <span>
              {finished} of {lessons}
            </span>
          </dd>
        </div>
        {average !== null && (
          <div>
            <dt>Average marks</dt>
            <dd>
              <Ring percent={average} size={84} />
              <span>{count(marked.length, 'result')}</span>
            </dd>
          </div>
        )}
      </dl>
    </section>
  )
}
