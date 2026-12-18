import { Select } from '@campus/ui'
import { stages, sources } from '@campus/contracts'
import type { EditorModel } from './useEditor'

export function AutomationFields({ model }: { model: EditorModel }) {
  const { kind, crm, rule, template, agents } = model
  return (
    <>
      {kind === 'rule' && (
        <>
          <label>
            Lead source
            <Select
              name="source"
              disabled={!!rule}
              defaultValue={rule?.source}
              options={sources.filter((s) => rule || !crm.rules.some((r) => r.source === s))}
            />
          </label>
          {agents}
          <label>
            First response (hours)
            <input
              type="number"
              name="hours"
              min={1}
              max={720}
              defaultValue={rule?.hours || 24}
              required
            />
          </label>
          <label>
            Create task at stage
            <Select name="trigger_stage" defaultValue={rule?.trigger_stage} options={stages} />
          </label>
          <label className="full">
            Automatic task title
            <input
              name="task"
              placeholder="Leave blank for assignment only"
              defaultValue={rule?.task}
            />
          </label>
          <small className="full muted">
            Assignment and response deadlines apply to new leads. Tasks are due on the day a record
            enters the selected stage.
          </small>
        </>
      )}
      {kind === 'field' && (
        <label className="full">
          Contact field label
          <input name="name" required maxLength={50} placeholder="Previous school" />
        </label>
      )}
      {kind === 'template' && (
        <>
          <label>
            Template name
            <input required name="name" defaultValue={template?.name} />
          </label>
          <label>
            Channel
            <Select
              name="channel"
              defaultValue={template?.channel}
              options={['Email', 'WhatsApp']}
            />
          </label>
          <label className="full">
            Email subject or approved WhatsApp template name
            <input name="subject" defaultValue={template?.subject} />
          </label>
          <label className="full">
            Message
            <textarea required name="body" rows={5} defaultValue={template?.body} />
          </label>
          <small className="full muted">
            Use {'{{guardian}}'} or {'{{student}}'} to personalise local templates.
          </small>
        </>
      )}
    </>
  )
}
