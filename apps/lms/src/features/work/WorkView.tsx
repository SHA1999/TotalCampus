import { Person } from '@campus/workspace/features/photos/Photos'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import NextLink from 'next/link'
import { useRouter } from 'next/navigation'
import type { BroughtCommand, MarkCommand, QuizResults, WorkDetail } from '@campus/contracts'
import { Button, Checkbox, useConfirmation, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { day, pretty } from '@campus/workspace/lib/format'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { ActionDialog, useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { Rows } from '@campus/workspace/features/forms/Rows'
import { classLink, link, Pending } from '../shared/Frame'
import { Files } from '../shared/Files'
import { OutsideLink } from '../shared/LessonText'
import { Questions } from '../shared/Questions'
import { ClassResults, hardest } from './ClassResults'
import { className, count } from '../shared/time'

const WorkDialog = dynamic(() => import('./WorkDialog').then((m) => m.WorkDialog), {
  loading: () => <LoadingOverlay />,
})
type Pupil = WorkDetail['roster'][number]

export function WorkView({ id }: { id: string }) {
  const { token } = useWorkspace()
  const router = useRouter()
  const { data, error, reload } = useReport<WorkDetail>('learning/work/' + encodeURIComponent(id))
  const [editing, setEditing] = useState(false)
  const [practising, setPractising] = useState(false)
  const [marking, setMarking] = useState<Pupil>()
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const { setNotice, toast } = useNotice()
  const { working, run } = useWork()
  const { ask, confirmation } = useConfirmation()
  const back = (
    <NextLink className="text-action" href={link('work')}>
      ← Classwork
    </NextLink>
  )
  if (!data)
    return (
      <>
        {back}
        <Pending error={error} reload={reload} label="answers" />
      </>
    )
  async function remove() {
    if (!data) return
    const sure = await ask({
      title: `Delete ${data.title}?`,
      description: 'It will be removed for every student in this class.',
      action: 'Delete classwork',
      destructive: true,
    })
    if (!sure) return
    await run('remove', async () => {
      try {
        await request('learning/remove', token, { kind: 'work', id, version: data.version })
        router.push(link('work'))
      } catch (err) {
        setProblem((err as Error).message)
      }
    })
  }
  const school = data.handIn === 'School'
  const ticking = school && data.published
  const absent = data.roster.filter((x) => !x.submission)
  async function tick(pupils: Pupil[], brought: boolean) {
    setSaving(true)
    setProblem('')
    try {
      const enrolmentIds = pupils.map((x) => x.enrolmentId)
      await request(`learning/work/${id}/brought`, token, {
        enrolmentIds,
        brought,
      } satisfies BroughtCommand)
    } catch (err) {
      setProblem((err as Error).message)
    }
    await reload()
    setSaving(false)
  }
  const finish = (message: string) => {
    setEditing(false)
    setMarking(undefined)
    setNotice(message)
    void reload()
  }
  return (
    <>
      <div className="lms-banner">
        {back}
        <div className="lms-banner-top">
          <h2>{data.title}</h2>
          {data.teach && (
            <div className="finance-actions">
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit
              </Button>
              {!data.submitted && !data.started && (
                <Button variant="secondary" disabled={!!working} onClick={() => void remove()}>
                  {working ? <Working>Deleting…</Working> : 'Delete'}
                </Button>
              )}
            </div>
          )}
        </div>
        <p>
          {data.kind} ·{' '}
          <NextLink className="lms-row-link" href={classLink(data)}>
            {className(data)}, {data.subject}
          </NextLink>{' '}
          · Due {pretty(data.due, true)} · {count(data.maximum, 'mark')}
          {school && ' · Hand in at school'}
          {data.minutes && ` · ${count(data.minutes, 'minute')}`}
          {data.lesson && ` · For the lesson “${data.lesson.title}”`}
          {!data.published && ' · Draft, hidden from students'}
        </p>
      </div>
      {error && <div role="alert">{error}</div>}
      {problem && <div role="alert">{problem}</div>}
      {data.results && (
        <ClassResults
          work={data}
          results={data.results}
          practise={data.teach ? () => setPractising(true) : undefined}
        />
      )}
      {(data.instructions || data.files.length > 0 || data.questions.length > 0) && (
        <section className="panel lms-body" aria-label="Instructions">
          {data.instructions && <p className="lms-plain">{data.instructions}</p>}
          <Files files={data.files} />
          {data.questions.length > 0 && (
            <details>
              <summary>Show {count(data.questions.length, 'question')} with answers</summary>
              <Questions questions={data.questions} />
            </details>
          )}
        </section>
      )}
      <section className="panel" aria-label={school ? 'Who brought it' : 'Answers'}>
        <div className="finance-heading">
          <div>
            <h2>{school ? 'Who brought it' : 'Answers'}</h2>
            <p>
              {data.submitted} of {data.students}{' '}
              {school ? 'brought it. Marks are optional.' : `handed in, ${data.toMark} to mark.`}
            </p>
          </div>
          {ticking && absent.length > 0 && (
            <Button variant="secondary" disabled={saving} onClick={() => void tick(absent, true)}>
              Tick everyone
            </Button>
          )}
        </div>
        <Rows
          empty="No students are placed in this section."
          columns={['Student', 'Roll', school ? 'Brought it' : 'Handed in', 'Marks', '']}
          rows={data.roster.map((x) => {
            const s = x.submission
            return {
              key: x.enrolmentId,
              cells: [
                <Person key="who" name={x.student} who={'enrolment:' + x.enrolmentId}>
                  {x.student}
                </Person>,
                x.roll,
                school ? (
                  <label key="tick" className="check">
                    <Checkbox
                      aria-label={x.student + ' brought it'}
                      checked={!!s}
                      // Marks stay with the tick, so it cannot be taken away under them.
                      disabled={saving || !ticking || (!!s && s.marks !== null)}
                      onCheckedChange={(on) => void tick([x], on === true)}
                    />
                  </label>
                ) : s ? (
                  <span key="when">
                    {pretty(s.submitted, true)}
                    {s.by === 'Parent' && ' by a parent'}{' '}
                    {s.late && <span className="badge s3">Late</span>}
                  </span>
                ) : (
                  'Not yet'
                ),
                !s
                  ? '–'
                  : s.marks !== null
                    ? `${s.marks} of ${data.maximum}`
                    : school
                      ? 'None'
                      : 'To mark',
                s && (
                  <button
                    className="text-action"
                    key="open"
                    aria-label={`${s.marks !== null ? 'Review' : school ? 'Add marks for' : 'Mark'} ${x.student}`}
                    onClick={() => setMarking(x)}
                  >
                    {s.marks !== null ? 'Review' : school ? 'Add marks' : 'Mark'}
                  </button>
                ),
              ],
            }
          })}
        />
      </section>
      {editing && (
        <WorkDialog
          classes={[data]}
          work={data}
          today={day()}
          close={() => setEditing(false)}
          done={() => finish('Classwork saved')}
        />
      )}
      {practising && data.results && (
        <WorkDialog
          classes={[data]}
          quiz={{
            title: ('Practice: ' + data.title).slice(0, 120),
            ai: { topic: mistakes(data, data.results), level: 'Easy' },
          }}
          today={day()}
          close={() => setPractising(false)}
          done={(next) => router.push(link('work', { work: next }))}
        />
      )}
      {marking?.submission && (
        <MarkDialog
          work={data}
          pupil={marking}
          close={() => {
            setMarking(undefined)
            // A changed answer is loaded before the next attempt.
            void reload()
          }}
          done={() => finish('Marks saved')}
        />
      )}
      {confirmation}
      {toast}
    </>
  )
}

// What a practice quiz is about: the questions that at least one student missed, hardest first.
function mistakes(work: WorkDetail, results: QuizResults) {
  const missed = hardest(work, results).filter((x) => x.percent < 100)
  const list = (missed.length ? missed : hardest(work, results)).slice(0, 3)
  return list
    .map((x) => x.prompt)
    .join(' / ')
    .slice(0, 300)
}

function MarkDialog({
  work,
  pupil,
  close,
  done,
}: {
  work: WorkDetail
  pupil: Pupil
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const s = pupil.submission!
  return (
    <ActionDialog
      title={pupil.student}
      action="Save marks"
      // Long work is read beside the marks. A short answer fits the usual dialog.
      size={work.questions.length || s.body.length > 500 ? 'large' : undefined}
      side={
        <>
          <label>
            Marks out of {work.maximum}
            <input
              name="marks"
              required
              inputMode="decimal"
              autoComplete="off"
              pattern="\d{1,4}(\.\d{1,2})?"
              data-pattern-message={`Enter marks from 0 to ${work.maximum}, such as 8 or 8.5.`}
              defaultValue={s.marks ?? ''}
            />
          </label>
          <label className="full">
            Feedback (optional)
            <textarea name="feedback" rows={3} maxLength={2000} defaultValue={s.feedback} />
          </label>
        </>
      }
      close={close}
      submit={async (form) => {
        await request(`learning/work/${work.id}/marks`, token, {
          enrolmentId: pupil.enrolmentId,
          marks: Number(form.get('marks')),
          feedback: String(form.get('feedback')),
          version: s.version,
        } satisfies MarkCommand)
        done()
      }}
    >
      <div className="full lms-answer">
        {s.by === 'School' && <p>Handed in at school on {pretty(s.submitted, true)}.</p>}
        {s.by === 'Parent' && <p>Handed in by a parent.</p>}
        {s.late && <span className="badge s3">Handed in late</span>}
        {s.body && <p className="lms-plain">{s.body}</p>}
        {s.link && <OutsideLink href={s.link} />}
        <Files files={s.files} />
        {work.questions.length > 0 && <Questions questions={work.questions} answers={s.answers} />}
      </div>
    </ActionDialog>
  )
}
