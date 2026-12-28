import { useEffect, useRef, useState } from 'react'
import NextLink from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, CircleCheckBig, Lock } from 'lucide-react'
import type {
  CoursePart,
  FamilyChild,
  LearnerCourseCard,
  LearnerOpenCourse,
  StepResult,
} from '@campus/contracts'
import { Button } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import type { Link } from '../shared/Frame'
import { count } from '../shared/time'
import { duration, lessonIcons, lessonNames, ParentNote } from './labels'
import { LessonStage } from './player/LessonStage'

export function CoursePlayer({
  card,
  child,
  own,
  units,
  lesson,
  link,
  reload,
}: {
  card: LearnerCourseCard
  child: FamilyChild
  // The student's own sign-in. A parent can look, but changes nothing.
  own: boolean
  units: LearnerOpenCourse['units']
  lesson: CoursePart
  link: Link
  reload: () => Promise<void>
}) {
  const { token } = useWorkspace()
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const [left, setLeft] = useState(
    lesson.steps.filter((x) => x.kind === 'Question' && !x.done).length,
  )
  // A page is done when the student says so. A video or slides must reach the end first.
  const [reached, setReached] = useState(
    lesson.finished || lesson.kind === 'Page' || (!!lesson.seen && lesson.seen >= 90),
  )
  const path = `learning/students/${child.id}/lessons/${lesson.id}`
  const lessons = units.flatMap((x) => x.lessons)
  const at = lessons.indexOf(lesson)
  const next = lessons[at + 1]
  const to = (x?: CoursePart) =>
    link('courses', x ? { course: card.id, lesson: x.id } : { course: card.id })

  // Places are sent one after another, so finishing the lesson never overtakes the last one.
  const sending = useRef<Promise<unknown>>(Promise.resolve())
  const keep = (place: number, percent: number) => {
    if (!own) return
    if (percent >= 90) setReached(true)
    sending.current = sending.current.then(() =>
      request(path + '/place', token, { place: String(place), percent }, 'POST', true).catch(
        () => {},
      ),
    )
  }
  useEffect(() => {
    // Opening a lesson starts the course.
    if (own)
      void (sending.current = request(
        path + '/place',
        token,
        { place: '', percent: 0 },
        'POST',
        true,
      ).catch(() => {}))
  }, [])
  async function finish(go: boolean) {
    if (saving) return
    setReached(true)
    if (!own || lesson.finished) return go ? router.push(to(next)) : undefined
    setSaving(true)
    setProblem('')
    try {
      await sending.current
      await request(path, token, { done: true })
      await reload()
      if (go) router.push(to(next))
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const waiting = left > 0 || !reached
  // A linked video cannot always say that it ended, so the student may go on.
  const unsure = lesson.kind === 'Video' && !lesson.mediaId
  return (
    <div className="course-player">
      <header>
        <NextLink className="text-action" href={to()}>
          ← {card.title}
        </NextLink>
        <span>
          <progress value={card.finished} max={card.lessons} aria-label="Lessons finished here" />
          <small>
            {card.finished} of {count(card.lessons, 'lesson')} finished
          </small>
        </span>
      </header>
      <ParentNote child={child} />
      <article className="panel" aria-labelledby="lesson-title">
        <div className="course-player-title">
          <small>
            Lesson {at + 1} of {lessons.length} · {lessonNames[lesson.kind]}
            {lesson.minutes && ` · ${duration(lesson.minutes)}`}
          </small>
          <h2 id="lesson-title">{lesson.title}</h2>
        </div>
        <LessonStage
          lesson={lesson}
          strict={own && card.required && !lesson.finished}
          answer={
            own
              ? (stepId, choice) => request<StepResult>(path + '/answer', token, { stepId, choice })
              : undefined
          }
          keep={keep}
          answered={setLeft}
          ended={() => void finish(lesson.kind === 'Slides')}
          endLabel={next ? 'Next lesson' : 'Finish'}
        />
        {problem && <div role="alert">{problem}</div>}
        <footer>
          <Button
            variant="secondary"
            disabled={!at}
            onClick={() => router.push(to(lessons[at - 1]))}
          >
            Previous lesson
          </Button>
          <span role="status">
            {lesson.finished ? (
              <span className="badge s4">
                <CircleCheckBig size={14} aria-hidden /> Lesson finished
              </span>
            ) : own && left > 0 ? (
              `${count(left, 'question')} left to answer`
            ) : own && !reached ? (
              lesson.kind === 'Video' ? (
                'Watch to the end to finish'
              ) : (
                'Go to the last slide to finish'
              )
            ) : null}
          </span>
          {lesson.finished || !own ? (
            <Button disabled={!!next?.locked} onClick={() => router.push(to(next))}>
              {next ? 'Next lesson' : 'Back to the course'} <ArrowRight size={16} aria-hidden />
            </Button>
          ) : (
            <Button
              disabled={saving || (waiting && !(unsure && !left))}
              onClick={() => void finish(true)}
            >
              {saving ? 'Saving…' : 'Finish and continue'}
            </Button>
          )}
        </footer>
      </article>
      <nav className="panel" aria-label="Lessons">
        {units.map((unit) => (
          <div key={unit.id}>
            <h3>{unit.title}</h3>
            {unit.lessons.map((x) => {
              const Icon = x.finished ? CircleCheckBig : x.locked ? Lock : lessonIcons[x.kind]
              const inside = (
                <>
                  <Icon size={17} aria-hidden data-done={x.finished || undefined} />
                  <span>
                    {x.title}
                    <small>
                      {[lessonNames[x.kind], x.minutes && duration(x.minutes), x.locked && 'locked']
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                </>
              )
              return x.locked ? (
                <div key={x.id} data-locked>
                  {inside}
                </div>
              ) : (
                <NextLink
                  key={x.id}
                  href={to(x)}
                  aria-current={x.id === lesson.id ? 'true' : undefined}
                >
                  {inside}
                </NextLink>
              )
            })}
          </div>
        ))}
      </nav>
    </div>
  )
}
