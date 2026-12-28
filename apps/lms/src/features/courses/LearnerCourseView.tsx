import { useState } from 'react'
import NextLink from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ArrowRight, Award, Check, CircleCheckBig, Lock } from 'lucide-react'
import type { CoursePart, LearnerCourseCard, LearnerOpenCourse } from '@campus/contracts'
import { Button, Form } from '@campus/ui'
import { request } from '@campus/api-client'
import { pretty } from '@campus/workspace/lib/format'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useReport } from '@campus/workspace/features/forms/shared'
import { Progress } from '../classes/SubjectGrid'
import { AskQuestions } from '../shared/AskQuestions'
import { Pending, type Learner } from '../shared/Frame'
import { count } from '../shared/time'
import { Certificate } from './Certificate'
import { CoursePlayer } from './CoursePlayer'
import {
  CourseBadge,
  CourseCover,
  dueLabel,
  duration,
  KindTag,
  lessonIcons,
  lessonNames,
  ParentNote,
} from './labels'

// The front page of a course. With a lesson in the address, it plays that lesson instead.
export function LearnerCourseView({ id, child, link }: Learner & { id: string }) {
  const chosen = useSearchParams().get('lesson')
  const base = `learning/students/${child.id}/courses`
  const cards = useReport<LearnerCourseCard[]>(base)
  const course = useReport<LearnerOpenCourse>(base + '/' + encodeURIComponent(id))
  const [printing, setPrinting] = useState(false)
  const back = (
    <NextLink className="text-action" href={link('courses')}>
      ← Courses
    </NextLink>
  )
  const card = cards.data?.find((x) => x.id === id)
  const reload = async () => {
    await Promise.all([cards.reload(), course.reload()])
  }
  if (!card || !course.data)
    return (
      <>
        {back}
        <Pending error={course.error || cards.error} reload={reload} label="course" />
      </>
    )
  const own = !child.relationship && child.active
  const passed = card.certificate
  const lessons = course.data.units.flatMap((x) => x.lessons)
  const lesson = lessons.find((x) => x.id === chosen && !x.locked)
  if (lesson)
    return (
      <CoursePlayer
        key={lesson.id}
        {...{ card, child, own, lesson, link, reload }}
        units={course.data.units}
      />
    )
  const next = lessons.find((x) => !x.finished && !x.locked) ?? lessons[0]
  const testing = card.finished === card.lessons && card.test > 0 && !passed
  return (
    <>
      {back}
      <ParentNote child={child} />
      <section className="lms-hero course-hero" aria-label="About this course">
        <div className="lms-hero-main">
          <span className="course-card-top">
            <KindTag required={card.required} />
            <CourseBadge course={card} />
          </span>
          <h2>{card.title}</h2>
          {card.summary && <p className="lms-plain">{card.summary}</p>}
          <p>
            {[
              `By ${card.by}`,
              count(card.lessons, 'lesson'),
              card.minutes > 0 && duration(card.minutes),
              card.due && !passed && dueLabel(card.due),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {next &&
            (testing ? (
              <a className="lms-hero-button" href="#final-test">
                Go to the final test <ArrowRight size={16} aria-hidden />
              </a>
            ) : (
              <NextLink
                className="lms-hero-button"
                href={link('courses', { course: id, lesson: next.id })}
              >
                {!own
                  ? 'Look inside'
                  : passed
                    ? 'Go over it again'
                    : card.joined
                      ? 'Continue'
                      : 'Start course'}{' '}
                <ArrowRight size={16} aria-hidden />
              </NextLink>
            ))}
        </div>
        <CourseCover course={card} />
      </section>
      {(course.error || cards.error) && <div role="alert">{course.error || cards.error}</div>}
      {passed && (
        <section className="panel lms-now" aria-label="Certificate">
          <span className="metric-icon">
            <Award size={17} />
          </span>
          <div>
            <h2>Course completed</h2>
            <p>
              {pretty(passed.finished, true)} · Certificate {passed.code}
            </p>
          </div>
          <Button onClick={() => setPrinting(true)}>Print certificate</Button>
        </section>
      )}
      <div className={card.outcomes.length ? 'course-columns' : undefined}>
        <section className="panel" aria-label="Lessons">
          <div className="finance-heading">
            <div>
              <h2>Lessons</h2>
              {card.inOrder && <p>Each lesson opens after the one before it.</p>}
            </div>
            <div className="lms-progress">
              <Progress
                subject={{ subject: card.title, lessons: card.lessons, finished: card.finished }}
              />
            </div>
          </div>
          {course.data.units.map((unit) => (
            <section className="lms-unit" key={unit.id} aria-label={unit.title}>
              <div className="lms-unit-title">
                <h3>{unit.title}</h3>
                <small>{count(unit.lessons.length, 'lesson')}</small>
              </div>
              <ul className="course-lessons">
                {unit.lessons.map((x) => (
                  <li key={x.id}>
                    <LessonRow lesson={x} href={link('courses', { course: id, lesson: x.id })} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </section>
        {card.outcomes.length > 0 && (
          <section className="panel course-outcomes" aria-label="What you will learn">
            <h2>What you will learn</h2>
            <ul>
              {card.outcomes.map((x) => (
                <li key={x}>
                  <Check size={17} aria-hidden /> <span>{x}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {card.test > 0 && !passed && (
        <FinalTest
          key={card.attempts}
          card={card}
          questions={own ? course.data.questions : []}
          own={own}
          path={`${base}/${id}/test`}
          done={reload}
        />
      )}
      {printing && passed && <Certificate {...passed} done={() => setPrinting(false)} />}
    </>
  )
}

function LessonRow({ lesson: x, href }: { lesson: CoursePart; href: string }) {
  const Icon = x.finished ? CircleCheckBig : x.locked ? Lock : lessonIcons[x.kind]
  const inside = (
    <>
      <Icon size={18} aria-hidden data-done={x.finished || undefined} />
      <span>{x.title}</span>
      <small>
        {[lessonNames[x.kind], x.minutes && duration(x.minutes)].filter(Boolean).join(' · ')}
      </small>
      {(x.finished || x.locked) && (
        <span className="lms-spoken">{x.finished ? 'Finished' : 'Locked'}</span>
      )}
    </>
  )
  return x.locked ? <div data-locked>{inside}</div> : <NextLink href={href}>{inside}</NextLink>
}

function FinalTest({
  card,
  questions,
  own,
  path,
  done,
}: {
  card: LearnerCourseCard
  questions: LearnerOpenCourse['questions']
  own: boolean
  path: string
  done: () => Promise<void>
}) {
  const { token } = useWorkspace()
  const [answers, setAnswers] = useState<(number | null)[]>(() =>
    Array.from({ length: card.test }, () => null),
  )
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const ready = card.finished === card.lessons
  async function send() {
    if (saving) return
    if (answers.includes(null)) return setProblem('Answer every question before you finish.')
    setSaving(true)
    setProblem('')
    try {
      await request(path, token, { answers })
      await done()
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <section className="panel lms-body" aria-label="Final test" id="final-test">
      <h2>Final test</h2>
      <p>
        {count(card.test, 'question')}, {card.pass}% to pass.{' '}
        {!ready && 'It opens when every lesson is finished.'}
      </p>
      {card.best !== null && (
        <p role="status">
          Best result so far: {card.best}%. {own && 'Read the lessons again and have another try.'}
        </p>
      )}
      {own && ready && questions.length > 0 && (
        <Form
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
        >
          <fieldset disabled={saving} className="lms-form">
            <AskQuestions questions={questions} answers={answers} choose={setAnswers} />
          </fieldset>
          {problem && <div role="alert">{problem}</div>}
          <div className="lms-form-end">
            <Button disabled={saving}>{saving ? 'Checking…' : 'Finish test'}</Button>
          </div>
        </Form>
      )}
    </section>
  )
}
