import NextLink from 'next/link'
import { CircleCheck, ListChecks } from 'lucide-react'
import type { LessonQuiz } from '@campus/contracts'
import { pretty } from '@campus/workspace/lib/format'
import type { Learner } from '../shared/Frame'
import { count } from '../shared/time'

// The quiz at the end of a lesson. Handing it in finishes the lesson.
export function LessonQuizCard({
  quiz,
  own,
  link,
}: {
  quiz: LessonQuiz
  own: boolean
  link: Learner['link']
}) {
  const facts = [
    count(quiz.count, 'question'),
    count(quiz.maximum, 'mark'),
    quiz.minutes && count(quiz.minutes, 'minute'),
  ]
    .filter(Boolean)
    .join(' · ')
  const done = !!quiz.submitted
  return (
    <section className="lms-quiz-card" aria-label="Lesson quiz" data-done={done || undefined}>
      {done ? <CircleCheck size={26} aria-hidden /> : <ListChecks size={26} aria-hidden />}
      <div>
        <h3>{quiz.title}</h3>
        <p>
          {done
            ? quiz.marks === null
              ? 'Handed in'
              : `${quiz.marks} of ${quiz.maximum} marks`
            : quiz.closed
              ? `Closed after ${pretty(quiz.due)}`
              : own
                ? `${facts}. Hand it in by ${pretty(quiz.due)} to finish this lesson.`
                : `${facts}. Due ${pretty(quiz.due)}.`}
        </p>
      </div>
      <NextLink
        className={done || quiz.closed || !own ? 'secondary' : 'primary'}
        href={link('work', { work: quiz.id })}
      >
        {done ? 'See the answers' : quiz.closed || !own ? 'Open quiz' : 'Take the quiz'}
      </NextLink>
    </section>
  )
}
