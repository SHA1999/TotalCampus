import NextLink from 'next/link'
import type { Lecture, Teaching } from '@campus/contracts'
import { useReport } from '@campus/workspace/features/forms/shared'
import { ClassGrid } from '../classes/ClassGrid'
import { classLink, link, Pending } from '../shared/Frame'
import { DayList, NowPanel, teacherLabels } from '../shared/Lectures'
import { className, count, useNewDay, useNow } from '../shared/time'

export function TeachingHome() {
  const { data, error, reload } = useReport<Teaching>('learning/teaching')
  const now = useNow()
  useNewDay(now.day, reload)
  if (!data) return <Pending error={error} reload={reload} label="your lectures" />
  const toMark = data.work.filter((x) => x.toMark)
  const href = (x: Lecture) => classLink(x)
  return (
    <>
      {error && <div role="alert">{error}</div>}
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
                  <span className="badge s2">{count(x.toMark, 'answer')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="finance-empty">Nothing is waiting for marks.</p>
          )}
        </section>
      </div>
      <ClassGrid classes={data.classes} today={data.today} />
    </>
  )
}
