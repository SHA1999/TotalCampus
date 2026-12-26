import { Checkbox } from '@campus/ui'
import { autoTopics, classOptions, commonTopics } from '@campus/contracts'
import type { EditorModel } from './useEditor'

// One of the school's own answers to what families ask.
export function AnswerFields({ model }: { model: EditorModel }) {
  const { kind, crm, modal } = model
  if (kind !== 'answer') return null
  const answer = crm.answers.find((a) => a.id === modal.key)
  return (
    <>
      <label>
        Topic
        <input
          name="topic"
          required
          minLength={2}
          maxLength={60}
          list="answer-topics"
          defaultValue={answer?.topic ?? modal.topic}
        />
        <datalist id="answer-topics">
          {commonTopics.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </label>
      <label className="two-thirds">
        Words families use (optional)
        <input
          name="words"
          maxLength={400}
          placeholder="hostel, boarding, accommodation"
          defaultValue={answer?.words.join(', ')}
        />
        <small className="muted">
          Separated by commas. An email with one of them gets this topic ticked.
        </small>
      </label>
      <label className="full">
        What the family reads
        <textarea
          name="body"
          required
          minLength={3}
          maxLength={1500}
          rows={7}
          defaultValue={answer?.body}
        />
        <small className="muted">Start each line with 1. 2. 3. or a dash to make a list.</small>
      </label>
      <fieldset className="full role-grid">
        <legend>Classes (none ticked means every class)</legend>
        {classOptions.map((c) => (
          <label key={c.value} className="check">
            <Checkbox
              name="grades"
              value={c.value}
              defaultChecked={answer?.grades.includes(Number(c.value))}
            />
            {c.label}
          </label>
        ))}
      </fieldset>
      <small className="full muted">
        {autoTopics.open}, {autoTopics.documents.toLowerCase()} and fees are filled in by the
        system, so they need no answer here.
      </small>
    </>
  )
}
