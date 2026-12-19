import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  workKinds,
  type ClassCard,
  type WorkCommand,
  type WorkDetail,
  type WorkKind,
} from '@campus/contracts'
import { Button, Checkbox, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { addDays, className, count } from '../shared/time'

type Draft = { key: number; prompt: string; options: string[]; answer: number; marks: string }

export function WorkDialog({
  classes,
  work,
  today,
  close,
  done,
}: {
  classes: Pick<ClassCard, 'sectionId' | 'subjectId' | 'grade' | 'section' | 'subject'>[]
  work?: WorkDetail
  today: string
  close: () => void
  done: (id: string) => void
}) {
  const { token } = useWorkspace()
  const [kind, setKind] = useState<WorkKind>(work?.kind ?? 'Assignment')
  const [published, setPublished] = useState(work?.published ?? true)
  const [questions, setQuestions] = useState<Draft[]>(() =>
    work?.questions.length
      ? work.questions.map((q, key) => ({ ...q, key, marks: String(q.marks) }))
      : [{ key: 0, prompt: '', options: ['', ''], answer: 0, marks: '1' }],
  )
  const next = useRef(questions.length)
  // Answers were given to these questions, so they stay as they were.
  const locked = !!work?.submitted
  const value = (x: { sectionId: string; subjectId: string }) => x.sectionId + '.' + x.subjectId
  return (
    <ActionDialog
      title={work ? 'Edit classwork' : 'New classwork'}
      action="Save classwork"
      close={close}
      submit={async (form, id) => {
        const [sectionId, subjectId] = work
          ? [work.sectionId, work.subjectId]
          : String(form.get('class') ?? value(classes[0])).split('.')
        const quiz = kind === 'Quiz'
        if (
          quiz &&
          questions.some((q) => new Set(q.options.map((x) => x.trim())).size < q.options.length)
        )
          throw Error('Each option in a question must be different.')
        const body = {
          id: work?.id ?? id,
          sectionId,
          subjectId,
          kind,
          title: String(form.get('title')),
          instructions: String(form.get('instructions')),
          due: String(form.get('due')),
          maximum: quiz ? 1 : locked ? work.maximum : Number(form.get('maximum')),
          questions: quiz
            ? questions.map(({ key: _, ...q }) => ({ ...q, marks: Number(q.marks) }))
            : [],
          published,
          version: work?.version ?? 0,
        } satisfies WorkCommand
        await request('learning/work', token, body)
        done(body.id)
      }}
    >
      {!work && classes.length > 1 && (
        <label className="full">
          Class
          <Select
            name="class"
            label="Class"
            options={classes.map((x) => ({
              value: value(x),
              label: `${className(x)}, ${x.subject}`,
            }))}
          />
        </label>
      )}
      <label className="full">
        Title
        <input name="title" required minLength={2} maxLength={120} defaultValue={work?.title} />
      </label>
      {!work && (
        <label>
          Type
          <Select
            label="Type"
            value={kind}
            onChange={(x) => setKind(x as WorkKind)}
            options={workKinds}
          />
        </label>
      )}
      <DatePicker
        label="Due date"
        name="due"
        required
        today={today}
        defaultValue={work?.due ?? addDays(today, 7)}
      />
      {kind === 'Assignment' && (
        <label>
          Maximum marks
          <input
            name="maximum"
            type="number"
            required
            min={1}
            max={1000}
            disabled={locked}
            defaultValue={work?.maximum ?? 10}
          />
        </label>
      )}
      <label className="full">
        Instructions (optional)
        <textarea name="instructions" rows={4} maxLength={5000} defaultValue={work?.instructions} />
      </label>
      {kind === 'Quiz' && locked && (
        <p className="full finance-copy">
          Students have already answered, so the questions cannot change.
        </p>
      )}
      {kind === 'Quiz' && !locked && <Builder {...{ questions, setQuestions, next }} />}
      <label className="full check">
        <Checkbox
          checked={published}
          disabled={locked}
          onCheckedChange={(x) => setPublished(x === true)}
        />
        Show this to students
      </label>
    </ActionDialog>
  )
}

function Builder({
  questions,
  setQuestions,
  next,
}: {
  questions: Draft[]
  setQuestions: (questions: Draft[]) => void
  next: { current: number }
}) {
  const total = questions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0)
  return (
    <div className="full lms-builder">
      {questions.map((q, i) => {
        const change = (fields: Partial<Draft>) =>
          setQuestions(questions.map((x) => (x.key === q.key ? { ...x, ...fields } : x)))
        return (
          <div key={q.key} role="group" aria-label={`Question ${i + 1}`}>
            <div className="lms-builder-top">
              <strong>Question {i + 1}</strong>
              <label>
                Marks
                <input
                  type="number"
                  required
                  min={1}
                  max={100}
                  value={q.marks}
                  onChange={(event) => change({ marks: event.target.value })}
                />
              </label>
              <button
                type="button"
                className="icon"
                aria-label={`Remove question ${i + 1}`}
                disabled={questions.length === 1}
                onClick={() => setQuestions(questions.filter((x) => x.key !== q.key))}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <label>
              Question
              <textarea
                required
                rows={2}
                minLength={2}
                maxLength={500}
                value={q.prompt}
                onChange={(event) => change({ prompt: event.target.value })}
              />
            </label>
            <small>Choose the circle beside the correct option.</small>
            {q.options.map((option, n) => (
              <div className="lms-option" key={n}>
                <input
                  type="radio"
                  name={'correct-' + q.key}
                  aria-label={`Option ${n + 1} is correct`}
                  checked={q.answer === n}
                  onChange={() => change({ answer: n })}
                />
                <input
                  required
                  maxLength={200}
                  aria-label={`Option ${n + 1}`}
                  placeholder={`Option ${n + 1}`}
                  value={option}
                  onChange={(event) =>
                    change({
                      options: q.options.map((x, at) => (at === n ? event.target.value : x)),
                    })
                  }
                />
                <button
                  type="button"
                  className="icon"
                  aria-label={`Remove option ${n + 1}`}
                  disabled={q.options.length === 2}
                  onClick={() =>
                    change({
                      options: q.options.filter((_, at) => at !== n),
                      answer: q.answer > n ? q.answer - 1 : q.answer === n ? 0 : q.answer,
                    })
                  }
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="text-action"
              disabled={q.options.length === 6}
              onClick={() => change({ options: [...q.options, ''] })}
            >
              <Plus size={14} /> Add option
            </button>
          </div>
        )
      })}
      <div className="finance-total">
        <Button
          type="button"
          variant="secondary"
          disabled={questions.length === 50}
          onClick={() =>
            setQuestions([
              ...questions,
              { key: next.current++, prompt: '', options: ['', ''], answer: 0, marks: '1' },
            ])
          }
        >
          <Plus size={16} /> Add question
        </Button>
        <span>Total: {count(total, 'mark')}</span>
      </div>
    </div>
  )
}
