import { useState } from 'react'
import NextLink from 'next/link'
import { ArrowRight, CirclePlay, Presentation, Search } from 'lucide-react'
import type { LearnerCourseCard } from '@campus/contracts'
import { Tabs } from '@campus/ui'
import { useReport } from '@campus/workspace/features/forms/shared'
import { Pending, type Learner } from '../shared/Frame'
import { Ring } from '../shared/Ring'
import { count } from '../shared/time'
import { CourseBadge, CourseCover, dueLabel, duration, KindTag } from './labels'

const percentOf = (x: LearnerCourseCard) =>
  x.certificate
    ? 100
    : x.lessons
      ? Math.round((x.finished * 100) / (x.lessons + (x.test ? 1 : 0)))
      : 0

// What a student has to finish, what they started, and what they can choose.
export function CourseCatalog({ child, link }: Learner) {
  const { data, error, reload } = useReport<LearnerCourseCard[]>(
    `learning/students/${child.id}/courses`,
  )
  const [category, setCategory] = useState('All')
  const [q, setQ] = useState('')
  if (!data) return <Pending error={error} reload={reload} label="courses" />
  if (!data.length)
    return (
      <section className="panel">
        <p className="finance-empty">
          No courses for this class yet. They appear here when a teacher publishes one.
        </p>
      </section>
    )
  const own = !child.relationship
  const required = data.filter((x) => x.required)
  const left = required.filter((x) => !x.certificate)
  const optional = data.filter((x) => !x.required)
  const [next] = [
    ...left,
    ...optional
      .filter((x) => x.joined && !x.certificate)
      .sort((a, b) => (b.opened ?? '').localeCompare(a.opened ?? '')),
  ]
  const done = data.filter((x) => x.certificate).length
  const categories = [...new Set(optional.map((x) => x.category).filter(Boolean))].sort()
  const word = q.trim().toLowerCase()
  const shown = optional.filter(
    (x) =>
      (category === 'All' || x.category === category) &&
      (!word || (x.title + ' ' + x.summary).toLowerCase().includes(word)),
  )
  const cards = (list: LearnerCourseCard[]) => (
    <div className="course-cards">
      {list.map((x) => (
        <Card key={x.id} course={x} href={link('courses', { course: x.id })} />
      ))}
    </div>
  )
  return (
    <>
      {error && <div role="alert">{error}</div>}
      <section className="lms-hero" aria-label="Course progress">
        <div className="lms-hero-main">
          <h2>
            {left.length
              ? `${count(left.length, 'mandatory course')} to finish`
              : required.length
                ? 'Every mandatory course is finished'
                : 'Learn something new'}
          </h2>
          <p>
            {left.some((x) => x.late)
              ? `${count(left.filter((x) => x.late).length, 'course')} overdue.`
              : 'Learn at your own pace and earn a certificate for each course.'}
          </p>
          {next && (
            <div className="lms-next">
              <div>
                <small>{next.joined ? 'Continue' : 'Up next'}</small>
                <strong>{next.title}</strong>
                <span>
                  {[
                    `${next.finished} of ${count(next.lessons, 'lesson')} finished`,
                    next.due && dueLabel(next.due),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <NextLink className="lms-hero-button" href={link('courses', { course: next.id })}>
                {!own ? 'Open' : next.joined ? 'Continue' : 'Start'}{' '}
                <ArrowRight size={16} aria-hidden />
              </NextLink>
            </div>
          )}
        </div>
        <dl>
          <div>
            <dt>Courses completed</dt>
            <dd>
              <Ring percent={(done * 100) / data.length} size={84} />
              <span>
                {done} of {data.length}
              </span>
            </dd>
          </div>
        </dl>
      </section>
      {required.length > 0 && (
        <section aria-labelledby="required-title">
          <h2 className="lms-title" id="required-title">
            Mandatory courses
          </h2>
          {cards([...left, ...required.filter((x) => x.certificate)])}
        </section>
      )}
      {optional.length > 0 && (
        <section aria-labelledby="optional-title">
          <div className="lms-banner-top lms-title">
            <h2 id="optional-title">Optional courses</h2>
            {optional.length > 4 && (
              <label className="search">
                <Search size={17} />
                <input
                  aria-label="Search optional courses"
                  placeholder="Search courses…"
                  value={q}
                  maxLength={80}
                  onChange={(event) => setQ(event.target.value)}
                />
              </label>
            )}
          </div>
          {categories.length > 1 && (
            <div className="course-filter">
              <Tabs values={['All', ...categories]} value={category} select={setCategory} />
            </div>
          )}
          {shown.length ? (
            cards(shown)
          ) : (
            <section className="panel">
              <p className="finance-empty">No course matches. Try another word.</p>
            </section>
          )}
        </section>
      )}
    </>
  )
}

function Card({ course: x, href }: { course: LearnerCourseCard; href: string }) {
  return (
    <NextLink className="panel course-card" href={href}>
      <CourseCover course={x} />
      <div>
        <span className="course-card-top">
          <KindTag required={x.required} />
          {x.due && !x.certificate && (
            <small data-late={x.late || undefined}>{dueLabel(x.due)}</small>
          )}
        </span>
        <strong>{x.title}</strong>
        {x.summary && <span className="lms-excerpt">{x.summary}</span>}
        <span className="course-card-about">
          {x.videos > 0 && (
            <span>
              <CirclePlay size={14} aria-hidden /> {count(x.videos, 'video')}
            </span>
          )}
          {x.slides > 0 && (
            <span>
              <Presentation size={14} aria-hidden /> {count(x.slides, 'slide lesson')}
            </span>
          )}
          <span>
            {[count(x.lessons, 'lesson'), x.minutes > 0 && duration(x.minutes)]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        <span className="course-card-end">
          <progress value={percentOf(x)} max={100} aria-label={x.title + ' progress'} />
          <span className="course-card-top">
            <CourseBadge course={x} />
            <small>{percentOf(x)}%</small>
          </span>
        </span>
      </div>
    </NextLink>
  )
}
