import { useState } from 'react'
import NextLink from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Award } from 'lucide-react'
import type { LearnerCourseCard, LearnerOpenCourse } from '@campus/contracts'
import { Button, Form } from '@campus/ui'
import { request } from '@campus/api-client'
import { pretty } from '@campus/workspace/lib/format'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useReport } from '@campus/workspace/features/forms/shared'
import { LessonReader } from '../classes/LessonReader'
import { Progress } from '../classes/SubjectGrid'
import { AskQuestions } from '../shared/AskQuestions'
import { Pending, type Learner } from '../shared/Frame'
import { count } from '../shared/time'
import { Certificate } from './Certificate'
import { CourseBadge } from './labels'

export function LearnerCourseView({ id, child, link }: Learner & { id: string }) {
  const router = useRouter()
  const lesson = useSearchParams().get('lesson') ?? undefined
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
  return (
    <>
      <div className="lms-banner">
        {back}
        <div className="lms-banner-top">
          <h2>{card.title}</h2>
          <CourseBadge course={card} />
        </div>
        {card.summary && <p className="lms-plain">{card.summary}</p>}
        <div className="lms-progress">
          <Progress
            subject={{ subject: card.title, lessons: card.lessons, finished: card.finished }}
          />
        </div>
      </div>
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
      <LessonReader
        child={child}
        course={course.data}
        link={link}
        reload={reload}
        chosen={lesson}
        choose={(x) => router.push(link('courses', { course: id, lesson: x }))}
        changed={() => undefined}
      />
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
    <section className="panel lms-body" aria-label="Final test">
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
