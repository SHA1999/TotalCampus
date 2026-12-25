import NextLink from 'next/link'
import { toTick } from '../work/status'
import type { Lecture, Teaching } from '@campus/contracts'
import { useReport } from '@campus/workspace/features/forms/shared'
import { ClassGrid } from '../classes/ClassGrid'
import { postTime } from '../discussion/Discussion'
import { classLink, link, Pending } from '../shared/Frame'
import { DayList, NowPanel, teacherLabels } from '../shared/Lectures'
import { className, count, useNewDay, useNow } from '../shared/time'
import { TeacherHero } from './TeacherHero'

export function TeachingHome() {
  const { data, error, reload } = useReport<Teaching>('learning/teaching')
  const now = useNow()
  useNewDay(now.day, reload)
  if (!data) return <Pending error={error} reload={reload} label="your lectures" />
  const toMark = data.work.filter((x) => x.toMark || toTick(x, data.today))
  // The work comes newest first.
  const quizzes = data.work.filter((x) => x.kind === 'Quiz' && x.submitted > 0).slice(0, 6)
  const href = (x: Lecture) => classLink(x)
  return (
    <>
      {error && <div role="alert">{error}</div>}
      <TeacherHero data={data} now={now} />
      <NowPanel
        lectures={data.lectures}
        now={now}
        closed={data.closed}
        classes={data.classes}
        labels={teacherLabels}
        href={href}
      />
      <div className="lms-columns">
        <section className="panel" aria-label="Today’s lectures">
          <div className="finance-heading">
            <h2>Today’s lectures</h2>
          </div>
          <DayList
            lectures={data.lectures}
            now={now}
            labels={teacherLabels}
            empty={data.closed ?? 'You have no lectures today.'}
            action={(x) => (
              <NextLink
                className="text-action"
                href={href(x)}
                aria-label={`Open ${teacherLabels.title(x)}, period ${x.period}`}
              >
                Open
              </NextLink>
            )}
          />
        </section>
        <section className="panel" aria-label="Work to mark">
          <div className="finance-heading">
            <h2>Work to mark</h2>
          </div>
          {toMark.length ? (
            <ul className="lms-list">
              {toMark.map((x) => (
                <li key={x.id}>
                  <NextLink href={link('work', { work: x.id })}>
                    <strong>{x.title}</strong>
                    <small>
                      {className(x)}, {x.subject}
                    </small>
                  </NextLink>
                  <span className="badge s2">
                    {x.toMark ? count(x.toMark, 'answer') : 'To tick'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="finance-empty">Nothing is waiting for you.</p>
          )}
        </section>
      </div>
      {data.questions.length > 0 && (
        <section className="panel" aria-label="Questions to answer">
          <div className="finance-heading">
            <h2>Questions to answer</h2>
          </div>
          <ul className="lms-list">
            {data.questions.map((x) => (
              <li key={x.id}>
                <NextLink href={classLink(x, 'Discussion')}>
                  <strong>
                    {x.student}, {className(x)}, {x.subject}
                  </strong>
                  <span className="lms-excerpt">{x.body}</span>
                  <small>{postTime(x.created)}</small>
                </NextLink>
              </li>
            ))}
          </ul>
        </section>
      )}
      {quizzes.length > 0 && (
        <section className="panel" aria-label="Quiz results">
          <div className="finance-heading">
            <h2>Quiz results</h2>
          </div>
          <ul className="lms-list lms-scores">
            {quizzes.map((x) => (
              <li key={x.id}>
                <NextLink href={link('work', { work: x.id })}>
                  <strong>{x.title}</strong>
                  <small>
                    {className(x)}, {x.subject} · {x.submitted} of {x.students} taken
                  </small>
                </NextLink>
                <div>
                  <progress
                    value={x.average ?? 0}
                    max={100}
                    data-low={(x.average ?? 0) < 50 || undefined}
                    aria-label={`${x.title}: class average`}
                  />
                  <span>{x.average ?? 0}% average</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ClassGrid classes={data.classes} today={data.today} />
    </>
  )
}
