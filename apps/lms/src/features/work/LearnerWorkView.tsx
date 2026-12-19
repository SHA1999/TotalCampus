import { useEffect, useRef, useState } from 'react'
import NextLink from 'next/link'
import type { LearnerWorkDetail, SubmitCommand } from '@campus/contracts'
import { Button, Form, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { pretty } from '@campus/workspace/lib/format'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { linkInput } from '../classes/ContentDialogs'
import { Pending, type Learner } from '../shared/Frame'
import { AskQuestions } from '../shared/AskQuestions'
import { FilePicker, useUploads } from '../shared/FilePicker'
import { Files } from '../shared/Files'
import { OutsideLink } from '../shared/LessonText'
import { Questions } from '../shared/Questions'
import { count } from '../shared/time'
import { LearnerStatus } from './status'

export function LearnerWorkView({ id, child, today, link }: Learner & { id: string }) {
  const path = `learning/students/${child.id}/work/${encodeURIComponent(id)}`
  const { data, error, reload } = useReport<LearnerWorkDetail>(path)
  const { setNotice, toast } = useNotice()
  const [changing, setChanging] = useState(false)
  const [late, setLate] = useState(false)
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
  const answering = own && (s ? canChange && changing : !!data.attempt || !data.closed)
  const waiting = answering && data.minutes !== null && !s && !data.attempt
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
          {data.minutes && ` · ${count(data.minutes, 'minute')}`}
        </p>
      </div>
      {error && <div role="alert">{error}</div>}
      {late && s && (
        <div role="status" className="panel lms-body">
          <p>The time ran out, so your saved answers were handed in.</p>
        </div>
      )}
      {(data.instructions || data.files.length > 0) && (
        <section className="panel lms-body" aria-label="Instructions">
          {data.instructions && <p className="lms-plain">{data.instructions}</p>}
          <Files files={data.files} />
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
      {waiting ? (
        <StartQuiz work={data} path={path} started={reload} />
      ) : answering ? (
        <AnswerForm
          key={s?.version ?? 0}
          work={data}
          path={path}
          expired={() => {
            setLate(true)
            void reload()
          }}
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
          {!s && !data.closed && !data.questions.length && (
            <p>
              {count(data.count, 'question')}. The questions appear when {child.name} starts the
              quiz.
            </p>
          )}
          {s?.link && <OutsideLink href={s.link} />}
          {s && <Files files={s.files} />}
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

function StartQuiz({
  work,
  path,
  started,
}: {
  work: LearnerWorkDetail
  path: string
  started: () => Promise<void>
}) {
  const { token } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const { ask, confirmation } = useConfirmation()
  async function start() {
    const sure = await ask({
      title: 'Start this quiz?',
      description: `You have ${count(work.minutes!, 'minute')}. The time keeps running if you close the page.`,
      action: 'Start quiz',
    })
    if (!sure) return
    setBusy(true)
    setProblem('')
    try {
      await request(path + '/start', token, {})
      await started()
    } catch (err) {
      setProblem((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <section className="panel lms-body" aria-label="Start">
      <h2>
        {count(work.count, 'question')}, {count(work.minutes!, 'minute')}
      </h2>
      <p>
        The time starts when you press Start and does not stop. Your answers are saved as you go and
        handed in when the time is over.
      </p>
      {problem && <div role="alert">{problem}</div>}
      <div>
        <Button disabled={busy} onClick={() => void start()}>
          Start
        </Button>
      </div>
      {confirmation}
    </section>
  )
}

// Counts down from what the server says is left, so a wrong clock on the device does not matter.
function useCountdown(seconds: number | null) {
  const [ends] = useState(() => performance.now() + (seconds ?? 0) * 1000)
  const read = () => Math.max(0, Math.ceil((ends - performance.now()) / 1000))
  const [left, setLeft] = useState(seconds ?? 0)
  useEffect(() => {
    if (seconds === null) return
    const timer = setInterval(() => setLeft(read()), 500)
    return () => clearInterval(timer)
  }, [])
  return left
}

function AnswerForm({
  work,
  path,
  done,
  expired,
}: {
  work: LearnerWorkDetail
  path: string
  done: () => void
  expired: () => void
}) {
  const { token } = useWorkspace()
  const [answers, setAnswers] = useState<(number | null)[]>(
    () => work.attempt?.answers ?? work.questions.map(() => null),
  )
  const timed = work.attempt !== null
  const left = useCountdown(work.attempt?.seconds ?? null)
  const uploads = useUploads(work.submission?.files)
  const [kept, setKept] = useState(answers)
  const [retry, setRetry] = useState(0)
  const saves = useRef(Promise.resolve())
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const { ask, confirmation } = useConfirmation()
  const quiz = work.kind === 'Quiz'
  const blank = answers.filter((x) => x === null).length
  // Keeps each choice on the server, in order, shortly after it is made.
  useEffect(() => {
    if (!timed || kept === answers) return
    const timer = setTimeout(() => {
      saves.current = saves.current.then(() =>
        request(path + '/answers', token, { answers }).then(
          () => setKept(answers),
          () => void setTimeout(() => setRetry((x) => x + 1), 4000),
        ),
      )
    }, 600)
    return () => clearTimeout(timer)
  }, [answers, retry])
  const over = timed && left === 0
  useEffect(() => {
    if (!over || saving) return
    setSaving(true)
    const command = { body: '', link: '', answers, version: 0 } satisfies SubmitCommand
    request(path, token, command).then(expired, expired)
  }, [over])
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
        answers: quiz ? answers : [],
        files: uploads.ids,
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
      <div className="lms-banner-top">
        <h2>{quiz ? 'Questions' : 'Your answer'}</h2>
        {timed && (
          <span
            className={'badge lms-clock ' + (left < 60 ? 's3' : 's0')}
            role="timer"
            aria-label="Time left"
          >
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
          </span>
        )}
      </div>
      <Form
        onSubmit={(event) => {
          event.preventDefault()
          void send(new FormData(event.currentTarget))
        }}
      >
        <fieldset disabled={saving} className="lms-form">
          {quiz ? (
            <AskQuestions questions={work.questions} answers={answers} choose={setAnswers} />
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
              <FilePicker uploads={uploads} limit="student" />
            </div>
          )}
        </fieldset>
        {problem && <div role="alert">{problem}</div>}
        <div className="lms-form-end">
          {quiz && (
            <span role="status">
              {work.questions.length - blank} of {work.questions.length} answered
              {timed && (kept === answers ? ', saved' : ', saving…')}
            </span>
          )}
          <Button disabled={saving || uploads.busy}>{saving ? 'Saving…' : 'Hand in'}</Button>
        </div>
      </Form>
      {confirmation}
    </section>
  )
}
