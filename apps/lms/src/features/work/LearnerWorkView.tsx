import { useState } from 'react'
import NextLink from 'next/link'
import type { LearnerWorkDetail, SubmitCommand } from '@campus/contracts'
import { Button, Form, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { pretty } from '@campus/workspace/lib/format'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { linkInput } from '../classes/ContentDialogs'
import { Pending, type Learner } from '../shared/Frame'
import { OutsideLink } from '../shared/LessonText'
import { Questions } from '../shared/Questions'
import { count } from '../shared/time'
import { LearnerStatus } from './status'

export function LearnerWorkView({ id, child, today, link }: Learner & { id: string }) {
  const path = `learning/students/${child.id}/work/${encodeURIComponent(id)}`
  const { data, error, reload } = useReport<LearnerWorkDetail>(path)
  const { setNotice, toast } = useNotice()
  const [changing, setChanging] = useState(false)
  const back = (
    <NextLink className="text-action" href={link('work')}>
      ← Classwork
    </NextLink>
  )
  if (!data)
    return (
      <>
        {back}
        <Pending error={error} reload={reload} label="classwork" />
      </>
    )
  const s = data.submission
  const own = !child.relationship && child.active
  const quiz = data.kind === 'Quiz'
  const canChange = own && !quiz && s?.marks === null
  const answering = own && (s ? canChange && changing : !data.closed)
  return (
    <>
      <div className="lms-banner">
        {back}
        <div className="lms-banner-top">
          <h2>{data.title}</h2>
          <LearnerStatus work={data} today={today} />
        </div>
        <p>
          {data.kind} · {data.subject} · Due {pretty(data.due, true)} ·{' '}
          {count(data.maximum, 'mark')}
        </p>
      </div>
      {error && <div role="alert">{error}</div>}
      {data.instructions && (
        <section className="panel lms-body" aria-label="Instructions">
          <p className="lms-plain">{data.instructions}</p>
        </section>
      )}
      {s && s.marks !== null && (
        <section className="panel lms-body" aria-label="Result">
          <h2>
            {s.marks} of {data.maximum} marks
          </h2>
          {s.feedback && <p className="lms-plain">{s.feedback}</p>}
          {quiz && !data.closed && <p>The correct answers appear after the due date.</p>}
        </section>
      )}
      {answering ? (
        <AnswerForm
          key={s?.version ?? 0}
          work={data}
          path={path}
          done={() => {
            setChanging(false)
            setNotice('Handed in')
            void reload()
          }}
        />
      ) : s || quiz ? (
        <section className="panel lms-body" aria-label="Answer">
          <h2>{s ? 'Answer' : 'Questions'}</h2>
          {!s && data.closed && <p>This quiz closed after its due date.</p>}
          {s?.body && <p className="lms-plain">{s.body}</p>}
          {s?.link && <OutsideLink href={s.link} />}
          {quiz && <Questions questions={data.questions} answers={s?.answers} />}
          {s && (
            <small>
              Handed in on {pretty(s.submitted, true)}
              {s.late && ', after the due date'}
            </small>
          )}
          {canChange && (
            <div>
              <Button variant="secondary" onClick={() => setChanging(true)}>
                Change answer
              </Button>
            </div>
          )}
        </section>
      ) : (
        <section className="panel">
          <p className="finance-empty">{child.name} has not handed this in yet.</p>
        </section>
      )}
      {toast}
    </>
  )
}

function AnswerForm({
  work,
  path,
  done,
}: {
  work: LearnerWorkDetail
  path: string
  done: () => void
}) {
  const { token } = useWorkspace()
  const [answers, setAnswers] = useState<(number | null)[]>(() => work.questions.map(() => null))
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const { ask, confirmation } = useConfirmation()
  const quiz = work.kind === 'Quiz'
  const blank = answers.filter((x) => x === null).length
  async function send(form: FormData) {
    if (saving) return
    if (quiz) {
      const sure = await ask({
        title: 'Hand in this quiz?',
        description: blank
          ? `${count(blank, 'question')} left blank. You can answer a quiz only once.`
          : 'You can answer a quiz only once.',
        action: 'Hand in',
      })
      if (!sure) return
    }
    setSaving(true)
    setProblem('')
    try {
      await request(path, token, {
        body: String(form.get('body') ?? ''),
        link: String(form.get('link') ?? ''),
        answers,
        version: work.submission?.version ?? 0,
      } satisfies SubmitCommand)
      done()
    } catch (err) {
      setProblem((err as Error).message)
      setSaving(false)
    }
  }
  return (
    <section className="panel lms-body" aria-label="Your answer">
      <h2>{quiz ? 'Questions' : 'Your answer'}</h2>
      <Form
        onSubmit={(event) => {
          event.preventDefault()
          void send(new FormData(event.currentTarget))
        }}
      >
        <fieldset disabled={saving} className="lms-form">
          {quiz ? (
            work.questions.map((q, i) => (
              <fieldset className="lms-ask" key={i}>
                <legend>
                  {i + 1}. {q.prompt} <small>{count(q.marks, 'mark')}</small>
                </legend>
                {q.options.map((option, n) => (
                  <label key={n}>
                    <input
                      type="radio"
                      name={'question-' + i}
                      checked={answers[i] === n}
                      onChange={() => setAnswers(answers.map((x, at) => (at === i ? n : x)))}
                    />
                    {option}
                  </label>
                ))}
              </fieldset>
            ))
          ) : (
            <div className="grid">
              <label className="full">
                Answer
                <textarea
                  name="body"
                  rows={8}
                  maxLength={10000}
                  defaultValue={work.submission?.body}
                />
              </label>
              <label className="full">
                Link to your work (optional)
                <input name="link" defaultValue={work.submission?.link} {...linkInput} />
              </label>
            </div>
          )}
        </fieldset>
        {problem && <div role="alert">{problem}</div>}
        <div className="lms-form-end">
          {quiz && (
            <span role="status">
              {work.questions.length - blank} of {work.questions.length} answered
            </span>
          )}
          <Button disabled={saving}>{saving ? 'Saving…' : 'Hand in'}</Button>
        </div>
      </Form>
      {confirmation}
    </section>
  )
}
