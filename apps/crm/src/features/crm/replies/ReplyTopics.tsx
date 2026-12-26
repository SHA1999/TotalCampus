import { autoTopics, classOptions, classTitle, yearTitle } from '@campus/contracts'
import { Checkbox, Select } from '@campus/ui'
import type { ReplyModel } from './useReply'

// The class, and a tick for each thing the reply can say about it.
export function ReplyTopics({
  model,
  write,
}: {
  model: ReplyModel
  write: (topic: string) => void
}) {
  const { draft, grade } = model
  const name = grade ? classTitle(grade) : ''
  const tag = (topic: string): [string, string] => {
    if (!draft || !grade) return ['', '']
    if (topic === autoTopics.open)
      return draft.open ? [name + ' is open', 's4'] : [name + ' is not open', 's2']
    if (topic === autoTopics.documents)
      return draft.documents.length
        ? [`${draft.documents.length} for ${name}`, 's0']
        : ['None needed', 's0']
    if (topic === autoTopics.fees)
      return draft.plans.length ? ['From fee plans', 's0'] : [`No fee plan for ${name}`, 's2']
    return model.find(topic) ? ['School’s answer', 's0'] : ['No answer yet', 's2']
  }
  return (
    <>
      <div className="reply-class">
        <label>
          Class
          <Select
            label="Class"
            required
            placeholder="Choose"
            value={grade ? String(grade) : ''}
            options={classOptions}
            onChange={(v) => model.setGrade(Number(v))}
          />
        </label>
        <label>
          Academic year
          <Select
            label="Academic year"
            value={draft ? String(draft.year) : ''}
            disabled={!draft}
            options={(draft?.years ?? []).map((y) => ({ value: String(y), label: yearTitle(y) }))}
            onChange={(v) => model.setYear(Number(v))}
          />
        </label>
      </div>
      <fieldset className="reply-topics">
        <legend>What to answer</legend>
        <small className="muted">
          {model.asked?.topics.length
            ? 'Ticked from the email. Add or remove any.'
            : 'Tick what the reply should say.'}
        </small>
        {model.topics.map((topic) => {
          const [words, tone] = tag(topic)
          return (
            <div key={topic}>
              <label className="check">
                <Checkbox
                  checked={model.on(topic)}
                  disabled={!model.ready(topic)}
                  onCheckedChange={(v) => model.toggle(topic, v === true)}
                />
                {topic}
              </label>
              {words && <span className={'badge ' + tone}>{words}</span>}
              {words && model.admin && !model.auto.includes(topic) && !model.find(topic) && (
                <button type="button" className="text-action" onClick={() => write(topic)}>
                  Write it
                </button>
              )}
            </div>
          )
        })}
        <div>
          <label className="check">
            <Checkbox checked={model.visit} onCheckedChange={(v) => model.setVisit(v === true)} />
            Invite for a visit
          </label>
        </div>
        {draft && grade && (
          <div>
            <label className="check">
              <Checkbox
                checked={model.link && draft.apply}
                disabled={!draft.apply}
                onCheckedChange={(v) => model.setLink(v === true)}
              />
              “Start the application” button
            </label>
          </div>
        )}
      </fieldset>
      {draft?.noApply && <small className="muted">{draft.noApply}</small>}
    </>
  )
}
