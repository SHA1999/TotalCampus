import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Check, Clock, FileUp, X } from './glyphs'
import {
  fileLimits,
  filesPerPlace,
  type LearnerWorkDetail,
  type Learning,
  type SubmitCommand,
} from '@campus/contracts'
import { request } from '@campus/api-client'
import { fileSize, useUploads } from '@campus/workspace/features/files/files'
import { useAnswers } from '@campus/workspace/features/work/useAnswers'
import { count } from '@campus/workspace/lib/lectures'
import { color } from '../theme'
import { Button, Field, Heading, Note, Press, Small, Txt } from './basics'
import { firstName, shortDay, usePhone } from './phone'
import { allowed, pickFiles } from './pick'
import { Sheet } from './Sheet'
import { useData, useStore, useToken } from './store'
import {
  Card,
  Done,
  FileList,
  Icon,
  List,
  Meter,
  OutsideLink,
  Pending,
  Problem,
  Row,
  Score,
  Screen,
  Step,
  styles as shared,
  useAction,
} from './ui'

const letters = 'ABCDEFGHIJ'

export function TaskScreen() {
  const { child, parent, today, id, back } = usePhone()
  const path = `learning/students/${child.id}/work/${encodeURIComponent(id ?? '')}`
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
  const school = data.handIn === 'School'
  const quiz = data.kind === 'Quiz'
  const canChange = data.answers && !quiz && s?.marks === null
  const answering = data.answers && (s ? canChange && changing : !!data.attempt || !data.closed)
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
      {(!!data.instructions || data.files.length > 0) && (
        <Card label="Instructions">
          {!!data.instructions && <Txt size={15.5}>{data.instructions}</Txt>}
          <FileList files={data.files} />
        </Card>
      )}
      {s && s.marks !== null && (
        <Card label="Result">
          <Score start={<Icon name="results" size={64} />} title={`${s.marks} of ${data.maximum}`}>
            <Meter
              value={s.marks}
              max={data.maximum}
              label={`${s.marks} of ${data.maximum} marks`}
            />
          </Score>
          {!!s.feedback && <Txt size={15.5}>{s.feedback}</Txt>}
          {quiz && !data.closed && !data.reveal && (
            <Note>The correct answers appear after the due date.</Note>
          )}
        </Card>
      )}
      {start ? (
        <StartQuiz work={data} path={path} started={reload} />
      ) : answering ? (
        <Answer work={data} path={path} done={() => finished('done')} />
      ) : quiz ? (
        <Answers work={data} />
      ) : school ? (
        <Card title={s ? 'Handed in at school' : 'Hand in at school'}>
          <Note>
            {s
              ? `The teacher ticked it on ${shortDay(s.submitted.slice(0, 10))}.`
              : data.due >= today
                ? `${parent ? firstName(child.name) + ' takes' : 'Take'} it to school ${data.due === today ? 'today' : 'on ' + shortDay(data.due)}. There is nothing to hand in here.`
                : 'The teacher has not ticked it yet.'}
          </Note>
        </Card>
      ) : (
        <Card title={parent ? firstName(child.name) + '’s answer' : 'Your answer'}>
          {!s && <Note>Not handed in yet.</Note>}
          {!!s?.body && <Txt size={15.5}>{s.body}</Txt>}
          {!!s?.link && (
            <OutsideLink href={s.link}>{s.link.replace(/^https:\/\//i, '')}</OutsideLink>
          )}
          {s && <FileList files={s.files} />}
          {s?.by === 'Parent' && <Note>Handed in by a parent.</Note>}
          {s?.late && <Note>Handed in after the due date.</Note>}
          {canChange && (
            <Button soft onPress={() => setChanging(true)}>
              Change answer
            </Button>
          )}
        </Card>
      )}
      {handed && (
        <Sheet label="Handed in" close={() => setHanded(undefined)}>
          {(dismiss) => (
            <>
              <Done title={handed === 'time' ? 'Time is over' : 'Handed in'}>
                {handed === 'time'
                  ? 'Your saved answers were handed in.'
                  : quiz
                    ? 'You can see your answers on this page.'
                    : 'You can change your answer until it is marked.'}
              </Done>
              <Button onPress={() => dismiss(back)}>Back to classwork</Button>
            </>
          )}
        </Sheet>
      )}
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
    <Card label="Start" style={shared.empty}>
      <Icon name="quiz" size={84} />
      <Heading>
        {count(work.count, 'question')}, {count(work.minutes!, 'minute')}
      </Heading>
      <Txt tone={color.muted} style={shared.center}>
        The time starts when you press Start and does not stop, even if you close the app. Your
        answers are saved as you go.
      </Txt>
      <Problem>{problem}</Problem>
      <Button
        disabled={busy}
        style={shared.wide}
        onPress={() =>
          void run(async () => {
            await request(path + '/start', token, {})
            await started()
          })
        }
      >
        {busy ? 'Starting…' : 'Start quiz'}
      </Button>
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
  const question = work.questions[at]
  const last = at === work.questions.length - 1
  useEffect(() => void drafts.set(path, { answers }), [answers])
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
  const low = left < 60
  return (
    <Screen
      title={work.title}
      sub={sub}
      aside={
        timed && (
          <View
            role="timer"
            aria-label="Time left"
            style={[styles.clock, low && { backgroundColor: color.badTint }]}
          >
            <Clock size={16} color={low ? color.bad : color.green} />
            <Txt size={16} weight={800} tone={low ? color.bad : color.green}>
              {clock}
            </Txt>
          </View>
        )
      }
    >
      <Card label="Question">
        <View style={styles.steps} aria-hidden>
          {work.questions.map((q, i) => (
            <View
              key={q.at}
              style={[
                styles.part,
                i === at && { backgroundColor: '#7ccfa9' },
                answers[q.at] !== null && { backgroundColor: color.green },
              ]}
            />
          ))}
        </View>
        <Small weight={700} tone={color.green}>
          Question {at + 1} of {work.questions.length}, {count(question.marks, 'mark')}
        </Small>
        <Heading size={21} style={{ marginBottom: 6 }}>
          {question.prompt}
        </Heading>
        <View role="radiogroup" aria-label={question.prompt} style={{ gap: 10, marginBottom: 8 }}>
          {question.options.map((option, n) => {
            const on = answers[question.at] === n
            return (
              <Press
                key={n}
                role="radio"
                aria-label={option}
                state={{ checked: on }}
                onPress={() => setAnswers(answers.map((x, i) => (i === question.at ? n : x)))}
                style={[styles.option, on && styles.chosen]}
              >
                <View style={[styles.letter, on && { backgroundColor: color.green }]}>
                  <Txt weight={700} tone={on ? color.white : color.muted}>
                    {letters[n]}
                  </Txt>
                </View>
                <Txt size={16} weight={on ? 600 : 400} style={shared.fill}>
                  {option}
                </Txt>
              </Press>
            )
          })}
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button soft disabled={!at} onPress={() => setAt(at - 1)} style={shared.fill}>
            Previous
          </Button>
          <Button onPress={() => (last ? setSure(true) : setAt(at + 1))} style={shared.fill}>
            {last ? 'Finish' : 'Next question'}
          </Button>
        </View>
        {timed && <Note role="status">{saved ? 'Answers saved' : 'Saving…'}</Note>}
      </Card>
      {sure && (
        <Sheet label="Hand in this quiz?" close={() => setSure(false)} busy={saving}>
          {(dismiss) => (
            <>
              <Heading size={22} weight={800}>
                Hand in this quiz?
              </Heading>
              <Txt tone={color.muted}>
                {blank ? `${count(blank, 'question')} left blank. ` : ''}You can answer a quiz only
                once.
              </Txt>
              <Problem>{problem}</Problem>
              <Button disabled={saving} onPress={() => void send()}>
                {saving ? 'Handing in…' : 'Hand in'}
              </Button>
              <Button soft disabled={saving} onPress={() => dismiss()}>
                Keep checking
              </Button>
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
        <Txt size={15.5}>
          {count(work.count, 'question')}.{' '}
          {work.closed
            ? 'This quiz closed after its due date.'
            : `The questions appear when ${parent ? firstName(child.name) + ' starts' : 'you start'} the quiz.`}
        </Txt>
      </Card>
    )
  return (
    <Card title={s ? (parent ? 'Answers' : 'Your answers') : 'Questions'}>
      {!s && work.closed && <Note>This quiz closed after its due date.</Note>}
      <List>
        {work.questions.map((q, i) => {
          const chosen = s?.answers[q.at] ?? null
          const right = !s || q.answer === null ? undefined : chosen === q.answer
          const text = chosen === null ? 'No answer' : q.options[chosen]
          const Mark = right ? Check : X
          return (
            <Row
              key={q.at}
              start={
                <Step state={right === undefined ? 'later' : right ? 'right' : 'wrong'}>
                  {(tone) =>
                    right === undefined ? (
                      <Txt size={14} weight={700} tone={tone}>
                        {i + 1}
                      </Txt>
                    ) : (
                      <View role="img" aria-label={right ? 'Right' : 'Wrong'}>
                        <Mark size={16} strokeWidth={3} color={tone} />
                      </View>
                    )
                  }
                </Step>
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
              {!!q.why && <Txt style={{ marginTop: 5 }}>{q.why}</Txt>}
            </Row>
          )
        })}
      </List>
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
  const { child, parent } = usePhone()
  const token = useToken()
  const { drafts } = useStore()
  const draft = drafts.get(path)
  const [body, setBody] = useState(draft?.body ?? work.submission?.body ?? '')
  const [link, setLink] = useState(draft?.link ?? work.submission?.link ?? '')
  const uploads = useUploads(work.submission?.files)
  const { busy, problem, setProblem, run } = useAction()
  useEffect(() => void drafts.set(path, { body, link }), [body, link])
  const empty = !body.trim() && !link.trim() && !uploads.items.length
  const add = async () => {
    setProblem('')
    try {
      const files = await pickFiles()
      const wrong = files.find((x) => !allowed(x.name))
      if (wrong) setProblem(`${wrong.name} is a kind of file that cannot be handed in.`)
      uploads.add(
        files.filter((x) => allowed(x.name)),
        fileLimits.student,
      )
    } catch {
      setProblem('The file could not be opened. Try again.')
    }
  }
  const send = () => {
    if (link.trim() && !/^https:\/\/.+/.test(link.trim()))
      return setProblem('Enter a link that starts with https://')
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
  }
  return (
    <Card title={parent ? 'Answer for ' + firstName(child.name) : 'Your answer'}>
      <Field label="Answer" multiline maxLength={10000} value={body} onChangeText={setBody} />
      <Field
        label="Link to your work (optional)"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="https://"
        maxLength={500}
        value={link}
        onChangeText={setLink}
      />
      {uploads.items.map((x) => (
        <View key={x.id} style={styles.upload}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Txt weight={600} numberOfLines={1} style={shared.fill}>
              {x.name}
            </Txt>
            <Small>
              {x.done < 1 && !x.problem ? Math.round(x.done * 100) + '%' : fileSize(x.bytes)}
            </Small>
            <Press
              fade
              aria-label={'Remove ' + x.name}
              onPress={() => uploads.remove(x.id)}
              style={{ width: 44, height: 44, marginVertical: -6 }}
            >
              <X size={18} color={color.text} />
            </Press>
          </View>
          {x.problem ? (
            <Problem>{x.problem}</Problem>
          ) : (
            x.done < 1 && <Meter value={x.done} max={1} label="Uploading" />
          )}
        </View>
      ))}
      <Button
        soft
        icon={<FileUp size={18} color={color.green} />}
        disabled={uploads.items.length >= filesPerPlace}
        onPress={() => void add()}
      >
        Add a photo or file
      </Button>
      <Problem>{problem}</Problem>
      <Button disabled={busy || uploads.busy || empty} onPress={send}>
        {busy ? 'Handing in…' : 'Hand in'}
      </Button>
    </Card>
  )
}

const styles = StyleSheet.create({
  clock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 8,
    paddingHorizontal: 15,
    borderRadius: 999,
    backgroundColor: color.white,
  },
  steps: { flexDirection: 'row', gap: 4, marginBottom: 4 },
  part: { flex: 1, height: 7, borderRadius: 4, backgroundColor: '#dfe5f1' },
  option: {
    minHeight: 56,
    paddingVertical: 8,
    paddingLeft: 9,
    paddingRight: 14,
    gap: 12,
    justifyContent: 'flex-start',
    borderWidth: 2,
    borderColor: '#d5dcea',
    borderRadius: 28,
  },
  chosen: { borderColor: color.green, backgroundColor: color.tint },
  letter: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.soft,
  },
  upload: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 18,
  },
})
