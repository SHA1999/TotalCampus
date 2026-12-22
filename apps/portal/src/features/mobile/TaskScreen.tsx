import { useEffect, useRef, useState } from 'react'
import { Check, Clock, FileUp, X } from 'lucide-react'
import {
  fileLimits,
  filesPerPlace,
  type LearnerWorkDetail,
  type Learning,
  type SubmitCommand,
} from '@campus/contracts'
import { request } from '@campus/api-client'
import { accept, fileSize, useUploads } from '@campus/workspace/features/files/files'
import { useAnswers } from '@campus/workspace/features/work/useAnswers'
import { count } from '@campus/workspace/lib/lectures'
import { firstName, shortDay, usePhone } from './phone'
import { useData, useStore, useToken } from './store'
import {
  Card,
  Done,
  FileList,
  Icon,
  Meter,
  OutsideLink,
  Pending,
  Problem,
  Row,
  Screen,
  Sheet,
  useAction,
} from './ui'

const letters = 'ABCDEFGHIJ'

export function TaskScreen() {
  const { child, parent, today, route, go, back } = usePhone()
  const path = `learning/students/${child.id}/work/${encodeURIComponent(route.id ?? '')}`
  const { data, error, reload } = useData<LearnerWorkDetail>(path)
  const learning = useData<Learning>('learning/students/' + child.id)
  const store = useStore()
  const [changing, setChanging] = useState(false)
  const [handed, setHanded] = useState<'done' | 'time'>()
  if (!data)
    return (
      <Screen title="Classwork">
        <Pending error={error} reload={reload} />
      </Screen>
    )
  const s = data.submission
  const own = !parent && child.active
  const quiz = data.kind === 'Quiz'
  const canChange = own && !quiz && s?.marks === null
  const answering = own && (s ? canChange && changing : !!data.attempt || !data.closed)
  const start = answering && data.minutes !== null && !s && !data.attempt
  const finished = async (how: 'done' | 'time') => {
    store.drafts.delete(path)
    setChanging(false)
    setHanded(how)
    await Promise.all([reload(), learning.reload()])
  }
  const sub = [
    data.subject,
    s
      ? 'handed in ' + shortDay(s.submitted.slice(0, 10))
      : data.due === today
        ? 'due today'
        : 'due ' + shortDay(data.due),
  ].join(', ')
  const sheet = handed && (
    <Sheet label="Handed in" close={() => setHanded(undefined)}>
      {() => (
        <>
          <Done title={handed === 'time' ? 'Time is over' : 'Handed in'}>
            {handed === 'time'
              ? 'Your saved answers were handed in.'
              : quiz
                ? 'You can see your answers on this page.'
                : 'You can change your answer until it is marked.'}
          </Done>
          <button className="m-button" onClick={() => (route.depth ? back() : go('work'))}>
            Back to classwork
          </button>
        </>
      )}
    </Sheet>
  )
  if (quiz && answering && !start)
    return (
      <Quiz
        key="quiz"
        work={data}
        path={path}
        sub={sub}
        done={() => finished('done')}
        expired={() => void finished('time')}
      />
    )
  return (
    <Screen title={data.title} sub={sub}>
      {(data.instructions || data.files.length > 0) && (
        <Card label="Instructions">
          {data.instructions && <p className="m-text">{data.instructions}</p>}
          <FileList files={data.files} />
        </Card>
      )}
      {s && s.marks !== null && (
        <Card label="Result">
          <div className="m-score">
            <Icon name="results" size={64} />
            <div>
              <strong>
                {s.marks} of {data.maximum}
              </strong>
              <Meter
                value={s.marks}
                max={data.maximum}
                label={`${s.marks} of ${data.maximum} marks`}
              />
            </div>
          </div>
          {s.feedback && <p className="m-text">{s.feedback}</p>}
          {quiz && !data.closed && !data.reveal && (
            <p className="m-note">The correct answers appear after the due date.</p>
          )}
        </Card>
      )}
      {start ? (
        <StartQuiz work={data} path={path} started={reload} />
      ) : answering ? (
        <Answer work={data} path={path} done={() => finished('done')} />
      ) : quiz ? (
        <Answers work={data} />
      ) : (
        <Card title={parent ? firstName(child.name) + '’s answer' : 'Your answer'}>
          {!s && <p className="m-note">Not handed in yet.</p>}
          {s?.body && <p className="m-text">{s.body}</p>}
          {s?.link && <OutsideLink href={s.link}>{s.link.replace(/^https:\/\//i, '')}</OutsideLink>}
          {s && <FileList files={s.files} />}
          {s?.late && <p className="m-note">Handed in after the due date.</p>}
          {canChange && (
            <button className="m-button soft" onClick={() => setChanging(true)}>
              Change answer
            </button>
          )}
        </Card>
      )}
      {sheet}
    </Screen>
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
  const token = useToken()
  const { busy, problem, run } = useAction()
  return (
    <Card label="Start" className="m-empty">
      <Icon name="quiz" size={84} />
      <h2>
        {count(work.count, 'question')}, {count(work.minutes!, 'minute')}
      </h2>
      <p>
        The time starts when you press Start and does not stop, even if you close the page. Your
        answers are saved as you go.
      </p>
      <Problem>{problem}</Problem>
      <button
        className="m-button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await request(path + '/start', token, {})
            await started()
          })
        }
      >
        {busy ? 'Starting…' : 'Start quiz'}
      </button>
    </Card>
  )
}

// One question at a time. The last step is handing in, which is asked once more.
function Quiz({
  work,
  path,
  sub,
  done,
  expired,
}: {
  work: LearnerWorkDetail
  path: string
  sub: string
  done: () => Promise<void>
  expired: () => void
}) {
  const token = useToken()
  const { drafts } = useStore()
  const { answers, setAnswers, timed, left, saved, blank, saving, setSaving } = useAnswers(
    work,
    path,
    expired,
    drafts.get(path)?.answers,
  )
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      work.questions.findIndex((q) => answers[q.at] === null),
    ),
  )
  const [sure, setSure] = useState(false)
  const [problem, setProblem] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const question = work.questions[at]
  const last = at === work.questions.length - 1
  useEffect(() => void drafts.set(path, { answers }), [answers])
  const step = (to: number) => {
    setAt(to)
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }))
  }
  async function send() {
    if (saving) return
    setSaving(true)
    setProblem('')
    try {
      await request(path, token, {
        body: '',
        link: '',
        answers,
        files: [],
        version: 0,
      } satisfies SubmitCommand)
      await done()
    } catch (err) {
      setProblem((err as Error).message)
      setSaving(false)
    }
  }
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  return (
    <Screen
      title={work.title}
      sub={sub}
      aside={
        timed && (
          <span className="m-clock" role="timer" aria-label="Time left" data-low={left < 60}>
            <Clock size={16} aria-hidden /> {clock}
          </span>
        )
      }
    >
      <Card label="Question" className="m-quiz">
        <div className="m-steps" aria-hidden>
          {work.questions.map((q, i) => (
            <i key={q.at} data-done={answers[q.at] !== null} data-at={i === at} />
          ))}
        </div>
        <small className="m-count">
          Question {at + 1} of {work.questions.length}, {count(question.marks, 'mark')}
        </small>
        <div className="m-question" key={question.at}>
          <h2 ref={heading} tabIndex={-1} id="m-question">
            {question.prompt}
          </h2>
          <div role="radiogroup" aria-labelledby="m-question" className="m-options">
            {question.options.map((option, n) => (
              <label key={n}>
                <input
                  type="radio"
                  name={'question-' + question.at}
                  checked={answers[question.at] === n}
                  onChange={() => setAnswers(answers.map((x, i) => (i === question.at ? n : x)))}
                />
                <span aria-hidden>{letters[n]}</span>
                {option}
              </label>
            ))}
          </div>
        </div>
        <div className="m-pair">
          <button className="m-button soft" disabled={!at} onClick={() => step(at - 1)}>
            Previous
          </button>
          <button className="m-button" onClick={() => (last ? setSure(true) : step(at + 1))}>
            {last ? 'Finish' : 'Next question'}
          </button>
        </div>
        {timed && (
          <small className="m-note" role="status">
            {saved ? 'Answers saved' : 'Saving…'}
          </small>
        )}
      </Card>
      {sure && (
        <Sheet label="Hand in this quiz?" close={() => setSure(false)} busy={saving}>
          {(dismiss) => (
            <>
              <h2>Hand in this quiz?</h2>
              <p>
                {blank ? `${count(blank, 'question')} left blank. ` : ''}You can answer a quiz only
                once.
              </p>
              <Problem>{problem}</Problem>
              <button className="m-button" disabled={saving} onClick={() => void send()}>
                {saving ? 'Handing in…' : 'Hand in'}
              </button>
              <button className="m-button soft" disabled={saving} onClick={dismiss}>
                Keep checking
              </button>
            </>
          )}
        </Sheet>
      )}
    </Screen>
  )
}

function Answers({ work }: { work: LearnerWorkDetail }) {
  const { child, parent } = usePhone()
  const s = work.submission
  if (!work.questions.length)
    return (
      <Card label="Questions">
        <p className="m-text">
          {count(work.count, 'question')}.{' '}
          {work.closed
            ? 'This quiz closed after its due date.'
            : `The questions appear when ${parent ? firstName(child.name) : 'you'} ${parent ? 'starts' : 'start'} the quiz.`}
        </p>
      </Card>
    )
  return (
    <Card title={s ? (parent ? 'Answers' : 'Your answers') : 'Questions'}>
      {!s && work.closed && <p className="m-note">This quiz closed after its due date.</p>}
      <ul className="m-list">
        {work.questions.map((q, i) => {
          const chosen = s?.answers[q.at] ?? null
          const right = q.answer === null ? undefined : chosen === q.answer
          const text = chosen === null ? 'No answer' : q.options[chosen]
          return (
            <Row
              key={q.at}
              start={
                <span
                  className="m-step"
                  data-state={!s || right === undefined ? 'later' : right ? 'right' : 'wrong'}
                >
                  {!s || right === undefined ? (
                    i + 1
                  ) : right ? (
                    <Check size={16} strokeWidth={3} aria-label="Right" />
                  ) : (
                    <X size={16} strokeWidth={3} aria-label="Wrong" />
                  )}
                </span>
              }
              title={q.prompt}
              sub={
                s
                  ? right === false
                    ? `${text}. Correct answer: ${q.options[q.answer!]}`
                    : text
                  : undefined
              }
            >
              {q.why && <p>{q.why}</p>}
            </Row>
          )
        })}
      </ul>
    </Card>
  )
}

function Answer({
  work,
  path,
  done,
}: {
  work: LearnerWorkDetail
  path: string
  done: () => Promise<void>
}) {
  const token = useToken()
  const { drafts } = useStore()
  const draft = drafts.get(path)
  const [body, setBody] = useState(draft?.body ?? work.submission?.body ?? '')
  const [link, setLink] = useState(draft?.link ?? work.submission?.link ?? '')
  const uploads = useUploads(work.submission?.files)
  const input = useRef<HTMLInputElement>(null)
  const { busy, problem, run } = useAction()
  useEffect(() => void drafts.set(path, { body, link }), [body, link])
  const empty = !body.trim() && !link.trim() && !uploads.items.length
  return (
    <Card title="Your answer">
      <form
        className="m-form"
        onSubmit={(event) => {
          event.preventDefault()
          void run(async () => {
            await request(path, token, {
              body,
              link: link.trim(),
              answers: [],
              files: uploads.ids,
              version: work.submission?.version ?? 0,
            } satisfies SubmitCommand)
            await done()
          })
        }}
      >
        <label>
          Answer
          <textarea
            rows={5}
            maxLength={10000}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        </label>
        <label>
          Link to your work (optional)
          <input
            type="url"
            inputMode="url"
            placeholder="https://"
            pattern="https://.+"
            title="Enter a link that starts with https://"
            maxLength={500}
            value={link}
            onChange={(event) => setLink(event.target.value)}
          />
        </label>
        {uploads.items.map((x) => (
          <div className="m-upload" key={x.id}>
            <span>
              <strong>{x.name}</strong>
              <small>
                {x.done < 1 && !x.problem ? Math.round(x.done * 100) + '%' : fileSize(x.bytes)}
              </small>
              <button
                type="button"
                aria-label={'Remove ' + x.name}
                onClick={() => uploads.remove(x.id)}
              >
                <X size={18} aria-hidden />
              </button>
            </span>
            {x.problem ? (
              <Problem>{x.problem}</Problem>
            ) : (
              x.done < 1 && <Meter value={x.done} max={1} label="Uploading" />
            )}
          </div>
        ))}
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={accept}
          aria-label="Files"
          onChange={(event) => {
            uploads.add([...(event.target.files ?? [])], fileLimits.student)
            event.target.value = ''
          }}
        />
        <button
          type="button"
          className="m-button soft"
          disabled={uploads.items.length >= filesPerPlace}
          onClick={() => input.current?.click()}
        >
          <FileUp size={18} aria-hidden /> Add a photo or file
        </button>
        <Problem>{problem}</Problem>
        <button className="m-button" disabled={busy || uploads.busy || empty}>
          {busy ? 'Handing in…' : 'Hand in'}
        </button>
      </form>
    </Card>
  )
}
