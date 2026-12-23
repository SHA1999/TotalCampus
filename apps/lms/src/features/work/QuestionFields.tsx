import { Plus, Trash2 } from 'lucide-react'
import type { QuizQuestion } from '@campus/contracts'

// One question while it is being written. Marks stay as typed until the form is saved.
export type Draft = Omit<QuizQuestion, 'marks'> & { key: number; marks: string; why: string }
export const blank = (key: number): Draft => ({
  key,
  prompt: '',
  options: ['', ''],
  answer: 0,
  marks: '1',
  why: '',
})
export const toDraft = (q: QuizQuestion, key: number): Draft => ({
  ...q,
  key,
  marks: String(q.marks),
  why: q.why ?? '',
})
export function toQuestion({ key: _, marks, ...q }: Draft): QuizQuestion {
  if (new Set(q.options.map((x) => x.trim())).size < q.options.length)
    throw Error('Each option in a question must be different.')
  return { ...q, marks: Number(marks) }
}

export function MarksField({ q, change }: { q: Draft; change: (fields: Partial<Draft>) => void }) {
  return (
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
  )
}

export function QuestionFields({
  q,
  change,
}: {
  q: Draft
  change: (fields: Partial<Draft>) => void
}) {
  return (
    <>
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
      <div className="lms-options">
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
                change({ options: q.options.map((x, at) => (at === n ? event.target.value : x)) })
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
      </div>
      <button
        type="button"
        className="text-action"
        disabled={q.options.length === 6}
        onClick={() => change({ options: [...q.options, ''] })}
      >
        <Plus size={14} /> Add option
      </button>
      <label>
        Why it is right (optional)
        <textarea
          rows={2}
          maxLength={500}
          value={q.why}
          placeholder="Students read this with the correct answer."
          onChange={(event) => change({ why: event.target.value })}
        />
      </label>
    </>
  )
}
