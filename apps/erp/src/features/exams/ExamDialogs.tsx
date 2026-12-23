'use client'
import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  classTitle,
  type Exam,
  type ExamCommand,
  type ExamList,
  type ExamPaper,
  type PaperCommand,
  type Subject,
} from '@campus/contracts'
import { Button, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'

export function ExamDialog({
  year,
  close,
  done,
}: {
  year: number
  close: () => void
  done: (id: string) => void
}) {
  const { data, token } = useWorkspace()
  const classes = [...new Set(data.sections.filter((s) => s.year === year).map((s) => s.grade))]
  return (
    <ActionDialog
      title="New exam"
      action="Create exam"
      close={close}
      disabled={!classes.length}
      submit={async (form, id) => {
        const name = String(form.get('name'))
        const body = { id, year, grade: Number(form.get('grade')), name } satisfies ExamCommand
        await request('erp/exams', token, body)
        done(id)
      }}
    >
      {!classes.length && (
        <p className="full finance-copy">
          Create a section for this academic year from Students first.
        </p>
      )}
      <label className="full">
        Exam name
        <input name="name" required minLength={2} maxLength={60} placeholder="Half yearly" />
      </label>
      <label>
        Class
        <Select
          name="grade"
          label="Class"
          options={classes
            .sort((a, b) => a - b)
            .map((grade) => ({ value: String(grade), label: classTitle(grade) }))}
        />
      </label>
    </ActionDialog>
  )
}

export function PaperDialog({
  exam,
  paper,
  subjects,
  today,
  close,
  done,
}: {
  exam: Exam
  paper?: ExamPaper
  subjects: Subject[]
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const taken = new Set(exam.papers.map((p) => p.subjectId))
  const options = subjects
    .filter((s) => s.id === paper?.subjectId || (s.active && !taken.has(s.id)))
    .map((s) => ({ value: s.id, label: s.name }))
  return (
    <ActionDialog
      title={paper ? 'Edit paper' : 'Add paper'}
      action="Save paper"
      close={close}
      disabled={!options.length}
      submit={async (form, id) => {
        const text = (name: string) => String(form.get(name))
        const body = {
          id: paper?.id ?? id,
          subjectId: text('subject'),
          held: text('held'),
          starts: text('starts'),
          ends: text('ends'),
          maximum: Number(form.get('maximum')),
          pass: Number(form.get('pass')),
          version: paper?.version ?? 0,
        } satisfies PaperCommand
        await request(`erp/exams/${exam.id}/papers`, token, body)
        done()
      }}
    >
      {!options.length && (
        <p className="full finance-copy">
          Every active subject has a paper. Add more subjects in Timetable.
        </p>
      )}
      <label className="full">
        Subject
        <Select
          name="subject"
          label="Subject"
          options={options}
          defaultValue={paper?.subjectId ?? options[0]?.value}
        />
      </label>
      <DatePicker
        label="Date"
        name="held"
        required
        today={today}
        defaultValue={paper?.held ?? today}
      />
      <span />
      <label>
        Starts
        <input name="starts" type="time" required defaultValue={paper?.starts ?? '09:00'} />
      </label>
      <label>
        Ends
        <input name="ends" type="time" required defaultValue={paper?.ends ?? '11:00'} />
      </label>
      <label>
        Maximum marks
        <input
          name="maximum"
          type="number"
          required
          min={1}
          max={1000}
          defaultValue={paper?.maximum ?? 80}
        />
      </label>
      <label>
        Pass mark
        <input
          name="pass"
          type="number"
          required
          min={0}
          max={1000}
          defaultValue={paper?.pass ?? 27}
        />
      </label>
    </ActionDialog>
  )
}

export function GradesDialog({
  scale,
  close,
  done,
}: {
  scale: ExamList['scale']
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [rows, setRows] = useState(
    scale.bands.map((band, key) => ({ key, grade: band.grade, minimum: String(band.minimum) })),
  )
  const next = useRef(rows.length)
  const change = (key: number, fields: { grade?: string; minimum?: string }) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...fields } : row)))
  return (
    <ActionDialog
      title="Edit grades"
      action="Save grades"
      size="wide"
      close={close}
      submit={async () => {
        const bands = rows.map((row) => ({ grade: row.grade, minimum: Number(row.minimum) }))
        await request('erp/grades', token, { version: scale.version, bands })
        done()
      }}
    >
      <p className="full finance-copy">
        A grade applies from its percentage up to the next one. Published report cards keep the
        grades they were issued with.
      </p>
      <div className="full finance-lines paired">
        {rows.map((row, i) => (
          <div className="grade-line" key={row.key} role="group" aria-label={`Grade ${i + 1}`}>
            <label>
              Grade
              <input
                required
                maxLength={4}
                pattern="[A-Za-z][A-Za-z0-9+\-]{0,3}"
                data-pattern-message="Start with a letter, such as A1 or B+."
                value={row.grade}
                onChange={(event) => change(row.key, { grade: event.target.value })}
              />
            </label>
            <label>
              From (%)
              <input
                type="number"
                required
                min={0}
                max={100}
                value={row.minimum}
                onChange={(event) => change(row.key, { minimum: event.target.value })}
              />
            </label>
            <button
              type="button"
              className="icon"
              aria-label={`Remove grade ${i + 1}`}
              disabled={rows.length <= 2}
              onClick={() => setRows(rows.filter((x) => x.key !== row.key))}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={rows.length >= 15}
            onClick={() => setRows([...rows, { key: next.current++, grade: '', minimum: '' }])}
          >
            <Plus size={16} /> Add grade
          </Button>
        </div>
      </div>
    </ActionDialog>
  )
}
