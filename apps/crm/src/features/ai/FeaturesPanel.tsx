import { aiFeatures, type AiFeature, type AiSettings } from '@campus/contracts'
import { Button, Checkbox, Form } from '@campus/ui'

const about: Record<AiFeature, { title: string; does: string; sent: string }> = {
  Quiz: {
    title: 'Write quiz questions',
    does: 'Drafts questions, answers and reasons in the quiz form.',
    sent: 'Class, subject, topic, lesson text and the questions already in the quiz.',
  },
  Lesson: {
    title: 'Draft lessons',
    does: 'Drafts the lesson text from its title.',
    sent: 'Class, subject, unit, lesson title and what the teacher types.',
  },
  'Class advice': {
    title: 'Suggest what to teach again',
    does: 'Explains the common mistakes after a quiz.',
    sent: 'Questions and how many students chose each option.',
  },
}

// What teachers may use AI for, what leaves the school, and what the school wants every answer to follow.
export function FeaturesPanel({
  data,
  disabled,
  save,
}: {
  data: AiSettings
  disabled: boolean
  save: (fields: Pick<AiSettings, 'features' | 'guidance'>) => void
}) {
  return (
    <section className="panel" aria-label="What teachers can use">
      <div className="finance-heading">
        <div>
          <h2>What teachers can use</h2>
          <p>
            Student names are never added to a request. A teacher checks every draft before students
            see it.
          </p>
        </div>
      </div>
      <Form
        key={data.version}
        className="ai-features"
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          save({
            features: aiFeatures.filter((x) => form.has(x)),
            guidance: String(form.get('guidance')).trim(),
          })
        }}
      >
        {aiFeatures.map((x) => (
          <div key={x} className="ai-feature">
            <label className="check">
              <Checkbox name={x} defaultChecked={data.features.includes(x)} />
              <strong>{about[x].title}</strong>
            </label>
            <p>{about[x].does}</p>
            <p>Sent to the provider: {about[x].sent}</p>
            <details>
              <summary>Read the instructions AI follows</summary>
              <p className="ai-text">{data.instructions[x]}</p>
            </details>
          </div>
        ))}
        <label>
          Your school’s own instructions (optional)
          <textarea
            name="guidance"
            rows={4}
            maxLength={1000}
            defaultValue={data.guidance}
            placeholder="Follow the CBSE syllabus and use British spelling."
          />
          <small>Added to every request. Do not write names or private details here.</small>
        </label>
        <Button disabled={disabled}>Save changes</Button>
      </Form>
    </section>
  )
}
