import NextLink from 'next/link'
import type { Lecture, Learning } from '@campus/contracts'
import { useReport } from '@campus/workspace/features/forms/shared'
import { SubjectGrid } from '../classes/SubjectGrid'
import { postTime } from '../discussion/Discussion'
import { Pending, type Learner } from '../shared/Frame'
import { DayList, learnerLabels, NowPanel } from '../shared/Lectures'
import { useNewDay, useNow } from '../shared/time'
import { LearnerHero } from './LearnerHero'
import { DueBadge, waiting } from '../work/status'
import { RequiredCourses } from '../courses/RequiredCourses'

export function LearnerHome({ child, link }: Learner) {
  const { data, error, reload } = useReport<Learning>('learning/students/' + child.id)
  const now = useNow()
  useNewDay(now.day, reload)
  if (!data) return <Pending error={error} reload={reload} label="today’s lectures" />
  const { week, subjects, work } = data
  const today = week.lectures.filter((x) => x.day === week.today)
  const holiday = week.closed.find((x) => x.day === week.today)?.name ?? null
  const due = work.filter((x) => waiting(x, week.today))
  const href = (x: Lecture) =>
    link('classes', { subject: x.subjectId, ...(x.lessonId ? { lesson: x.lessonId } : {}) })
  return (
    <>
      {error && <div role="alert">{error}</div>}
      <LearnerHero {...{ child, link, subjects, work, due, now }} />
      <NowPanel
        lectures={today}
        now={now}
        closed={holiday}
        classes={subjects}
        labels={learnerLabels}
        href={href}
      />
      <RequiredCourses child={child} link={link} />
      <div className="lms-columns">
        <section className="panel" aria-label="Today’s lectures">
          <div className="finance-heading">
            <h2>Today’s lectures</h2>
          </div>
          <DayList
            lectures={today}
            now={now}
            labels={learnerLabels}
            empty={holiday ?? 'There are no lectures today.'}
            action={(x) => (
              <NextLink
                className="text-action"
                href={href(x)}
                aria-label={`${x.lessonId ? 'Read the lesson for' : 'Open'} ${x.subject}, period ${x.period}`}
              >
                {x.lessonId ? 'Read lesson' : 'Open'}
              </NextLink>
            )}
          />
        </section>
        <section className="panel" aria-label="Work to do">
          <div className="finance-heading">
            <h2>Work to do</h2>
          </div>
          {due.length ? (
            <ul className="lms-list">
              {due.map((x) => (
                <li key={x.id}>
                  <NextLink href={link('work', { work: x.id })}>
                    <strong>{x.title}</strong>
                    <small>
                      {x.subject}, {x.kind.toLowerCase()}
                    </small>
                  </NextLink>
                  <DueBadge due={x.due} today={week.today} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="finance-empty">All classwork is handed in.</p>
          )}
        </section>
      </div>
      {data.announcements.length > 0 && (
        <section className="panel" aria-label="Announcements">
          <div className="finance-heading">
            <h2>Announcements</h2>
          </div>
          <ul className="lms-list">
            {data.announcements.map((x) => (
              <li key={x.id}>
                <NextLink href={link('classes', { subject: x.subjectId, tab: 'posts' })}>
                  <strong>{x.subject}</strong>
                  <span className="lms-excerpt">{x.body}</span>
                  <small>
                    {x.author}, {postTime(x.created)}
                  </small>
                </NextLink>
              </li>
            ))}
          </ul>
        </section>
      )}
      <SubjectGrid subjects={subjects} today={week.today} link={link} />
    </>
  )
}
