import { useState } from 'react'
import { Check, Circle, ListChecks } from 'lucide-react'
import type { FamilyChild, LearnerCourse } from '@campus/contracts'
import { Button, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useReport } from '@campus/workspace/features/forms/shared'
import { Pending, type Link } from '../shared/Frame'
import { LessonText } from '../shared/LessonText'
import { Listen } from '../shared/Listen'
import { LessonQuizCard } from './LessonQuizCard'

type ReaderProps = {
  child: FamilyChild
  chosen?: string
  choose: (lesson: string) => void
  changed: () => void
  link: Link
}
export function SubjectLessons({ subjectId, ...props }: ReaderProps & { subjectId: string }) {
  const { data, error, reload } = useReport<LearnerCourse>(
    `learning/students/${props.child.id}/subjects/${encodeURIComponent(subjectId)}`,
  )
  if (!data) return <Pending error={error} reload={reload} label="lessons" />
  return <LessonReader {...props} course={data} reload={reload} />
}

export function LessonReader({
  child,
  course,
  reload,
  chosen,
  choose,
  changed,
  link,
}: ReaderProps & { course: LearnerCourse; reload: () => Promise<void> }) {
  const { token } = useWorkspace()
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const lessons = course.units.flatMap((unit) => unit.lessons)
  if (!lessons.length)
    return (
      <section className="panel" aria-label="Lessons">
        <p className="finance-empty">Your teacher has not published a lesson yet.</p>
      </section>
    )
  // Opens the linked lesson, or the first one that is not finished.
  const lesson =
    lessons.find((x) => x.id === chosen) ?? lessons.find((x) => !x.finished) ?? lessons[0]
  const at = lessons.indexOf(lesson)
  const own = !child.relationship && child.active
  const finished = lessons.filter((x) => x.finished).length
  const { quiz } = lesson
  // An open quiz is what finishes its lesson, and an answer cannot be taken back.
  const byQuiz = !!quiz && (!!quiz.submitted || !quiz.closed)
  const minutes = Math.max(1, Math.round(lesson.body.split(/\s+/).length / 150))
  async function mark(done: boolean) {
    setSaving(true)
    setProblem('')
    try {
      await request(`learning/students/${child.id}/lessons/${lesson.id}`, token, { done })
      // Stay on this lesson after it counts as finished.
      choose(lesson.id)
      await reload()
      changed()
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const go = (step: number) => {
    setProblem('')
    choose(lessons[at + step].id)
  }
  return (
    <div className="lms-reader">
      <nav className="panel" aria-label="Lessons">
        <div className="lms-reader-progress">
          <progress value={finished} max={lessons.length} aria-label="Lessons finished here" />
          <small>
            {finished} of {lessons.length} done
          </small>
        </div>
        {course.units.map((unit) => (
          <div key={unit.id}>
            <h3>{unit.title}</h3>
            {unit.lessons.map((x) => (
              <button
                key={x.id}
                aria-current={x.id === lesson.id ? 'true' : undefined}
                onClick={() => {
                  setProblem('')
                  choose(x.id)
                }}
              >
                {x.finished ? (
                  <Check size={15} aria-label="Finished" />
                ) : (
                  <Circle size={15} aria-hidden />
                )}
                <span>{x.title}</span>
                {x.quiz && (
                  <ListChecks size={14} aria-label="Has a quiz" className="lms-has-quiz" />
                )}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <article className="panel" aria-labelledby="lesson-title">
        <div className="lms-reader-top">
          <small>
            Lesson {at + 1} of {lessons.length}
            {lesson.body && ` · ${minutes} min read`}
          </small>
          <Listen key={lesson.id} text={lesson.body} />
        </div>
        <h2 id="lesson-title">{lesson.title}</h2>
        <LessonText key={lesson.id} {...lesson} />
        {quiz && <LessonQuizCard quiz={quiz} own={own} link={link} />}
        {problem && <div role="alert">{problem}</div>}
        <div className="lms-reader-end">
          <Button variant="secondary" disabled={!at} onClick={() => go(-1)}>
            Previous
          </Button>
          {own && byQuiz && !lesson.finished ? (
            <span className="badge s2">The quiz finishes this lesson</span>
          ) : own && !(byQuiz && quiz?.submitted) ? (
            <Button
              variant={lesson.finished ? 'secondary' : 'default'}
              disabled={saving}
              onClick={() => void mark(!lesson.finished)}
            >
              {saving ? (
                <Working>Saving…</Working>
              ) : lesson.finished ? (
                'Mark as not done'
              ) : (
                'Mark as done'
              )}
            </Button>
          ) : (
            <span className={'badge ' + (lesson.finished ? 's4' : 's1')}>
              {lesson.finished ? 'Finished' : 'Not finished'}
            </span>
          )}
          <Button variant="secondary" disabled={at === lessons.length - 1} onClick={() => go(1)}>
            Next
          </Button>
        </div>
      </article>
    </div>
  )
}
