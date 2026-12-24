'use client'
import { PersonAvatar } from '@campus/workspace/features/photos/Photos'
import { useState } from 'react'
import {
  classTitle,
  type Exam,
  type ExamPaper,
  type MarkSheet,
  type MarkSheetCommand,
} from '@campus/contracts'
import { Button, Checkbox, Form, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useReport } from '@campus/workspace/features/forms/shared'

type Entry = { text: string; absent: boolean }

export function MarksView({
  exam,
  paper,
  sectionId,
  back,
  saved,
}: {
  exam: Exam
  paper: ExamPaper
  sectionId: string
  back: () => void
  saved: () => void
}) {
  const { data: workspace, token } = useWorkspace()
  const path = `erp/papers/${paper.id}/marks/${sectionId}`
  const { data, error, reload } = useReport<MarkSheet>(path)
  const [edits, setEdits] = useState<Record<string, Entry>>({})
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const { ask, confirmation } = useConfirmation()
  const students = data?.students ?? []
  const section = workspace.sections.find((s) => s.id === sectionId)
  const entryOf = (s: MarkSheet['students'][number]): Entry =>
    edits[s.enrolmentId] ?? { text: s.marks === null ? '' : String(s.marks), absent: s.absent }
  const left = students.filter((s) => {
    const entry = entryOf(s)
    return !entry.absent && !entry.text
  }).length

  async function leave() {
    const discard =
      !Object.keys(edits).length ||
      (await ask({
        title: 'Discard changes?',
        description: 'The marks you changed have not been saved.',
        action: 'Discard changes',
        destructive: true,
      }))
    if (discard) back()
  }
  async function save() {
    if (!data || saving) return
    setSaving(true)
    setProblem('')
    try {
      const marks = students.map((s) => {
        const { text, absent } = entryOf(s)
        return {
          enrolmentId: s.enrolmentId,
          marks: absent || !text ? null : Number(text),
          absent,
        }
      })
      await request(path, token, { version: data.version, marks } satisfies MarkSheetCommand)
      saved()
    } catch (err) {
      setProblem((err as Error).message)
      setSaving(false)
    }
  }
  return (
    <section className="panel" aria-label={`Marks for ${paper.subject}`}>
      <div className="finance-heading">
        <div>
          <button className="text-action" onClick={() => void leave()}>
            ← {exam.name}
          </button>
          <h2>
            {paper.subject}, {classTitle(exam.grade)} · {section?.label}
          </h2>
          <p>
            Out of {paper.maximum}. Pass mark {paper.pass}.
            {data?.actor && ` Last saved by ${data.actor}.`}
          </p>
        </div>
      </div>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {!data && !error && <LoadingPanel label="marks" />}
      {data?.closed && <p className="exam-note">{data.closed}</p>}
      {data && !students.length && <p className="finance-empty">No students in this section.</p>}
      {!!students.length && (
        <Form
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <fieldset className="grid marks-list" disabled={saving || !!data?.closed}>
            {students.map((s) => {
              const entry = entryOf(s)
              const change = (next: Partial<Entry>) =>
                setEdits({ ...edits, [s.enrolmentId]: { ...entry, ...next } })
              return (
                <div key={s.enrolmentId} role="group" aria-label={s.student}>
                  <span className="marks-student">
                    <span>{s.roll ?? '–'}</span>
                    <PersonAvatar name={s.student} who={'enrolment:' + s.enrolmentId} />
                    {s.student}
                  </span>
                  <input
                    aria-label={'Marks for ' + s.student}
                    inputMode="decimal"
                    autoComplete="off"
                    pattern="\d{1,4}(\.\d{1,2})?"
                    data-pattern-message={`Enter marks from 0 to ${paper.maximum}, such as 64 or 64.5.`}
                    disabled={entry.absent}
                    value={entry.absent ? '' : entry.text}
                    onChange={(event) => change({ text: event.target.value.trim() })}
                  />
                  <label>
                    <Checkbox
                      checked={entry.absent}
                      onCheckedChange={(value) => change({ absent: value === true, text: '' })}
                    />
                    Absent
                  </label>
                </div>
              )
            })}
          </fieldset>
          {problem && (
            <div role="alert">
              {problem}{' '}
              <button type="button" onClick={() => void reload()}>
                Refresh marks
              </button>
            </div>
          )}
          {!data?.closed && (
            <div className="marks-footer">
              <span role="status">
                {left
                  ? `${left} ${left === 1 ? 'student' : 'students'} still to enter. You can save now and finish later.`
                  : 'Every student is entered'}
              </span>
              <Button disabled={saving}>{saving ? 'Saving…' : 'Save marks'}</Button>
            </div>
          )}
        </Form>
      )}
      {confirmation}
    </section>
  )
}
