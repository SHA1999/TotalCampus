import { useState } from 'react'
import { Check, Circle } from 'lucide-react'
import type { FamilyChild, LearnerCourse } from '@campus/contracts'
import { Button } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useReport } from '@campus/workspace/features/forms/shared'
import { Pending } from '../shared/Frame'
import { LessonText } from '../shared/LessonText'

type ReaderProps = {
  child: FamilyChild
  chosen?: string
  choose: (lesson: string) => void
  changed: () => void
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
              </button>
            ))}
          </div>
        ))}
      </nav>
      <article className="panel" aria-labelledby="lesson-title">
        <small>
          Lesson {at + 1} of {lessons.length}
        </small>
        <h2 id="lesson-title">{lesson.title}</h2>
        <LessonText key={lesson.id} {...lesson} />
        {problem && <div role="alert">{problem}</div>}
        <div className="lms-reader-end">
          <Button variant="secondary" disabled={!at} onClick={() => go(-1)}>
            Previous
          </Button>
          {own ? (
            <Button
              variant={lesson.finished ? 'secondary' : 'default'}
              disabled={saving}
              onClick={() => void mark(!lesson.finished)}
            >
              {lesson.finished ? 'Mark as not done' : 'Mark as done'}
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
