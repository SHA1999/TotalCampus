import NextLink from 'next/link'
import type { LearnerWorkDetail } from '@campus/contracts'
import { Ring } from '../shared/Ring'
import type { Learner } from '../shared/Frame'

const cheer = (percent: number) =>
  percent === 100
    ? 'Every answer is right.'
    : percent >= 80
      ? 'Very good work.'
      : percent >= 50
        ? 'A good start. Read the ones you missed.'
        : 'Read the lesson again, then look at each answer.'

export function Result({
  work,
  own,
  link,
}: {
  work: LearnerWorkDetail
  own: boolean
  link: Learner['link']
}) {
  const s = work.submission
  if (!s || s.marks === null) return null
  const percent = (s.marks * 100) / work.maximum
  const quiz = work.kind === 'Quiz'
  const shown = work.closed || work.reveal
  return (
    <section className="lms-hero lms-result" aria-label="Result">
      <Ring percent={percent} />
      <div>
        <h2>
          {s.marks} of {work.maximum} marks
        </h2>
        {quiz && own && <p>{cheer(percent)}</p>}
        {s.feedback && <p className="lms-plain">{s.feedback}</p>}
        {quiz && !shown && <p>The correct answers appear after the due date.</p>}
        {quiz && work.lesson && <p>“{work.lesson.title}” is finished.</p>}
      </div>
      {work.lesson && (
        <NextLink
          className="lms-hero-button"
          href={link('classes', { subject: work.subjectId, lesson: work.lesson.id })}
        >
          Back to the lesson
        </NextLink>
      )}
    </section>
  )
}
