import { stages, sources } from '@campus/contracts'
import type { EditorModel } from '@/features/crm/editor/useEditor'

export function AutomationFields({ model }: { model: EditorModel }) {
  const { kind, crm, rule, template, agents, options } = model
  return (
    <>
      {kind === 'rule' && (
        <>
          <label>
            Enquiry source
            <select name="source" disabled={!!rule} defaultValue={rule?.source}>
              {options(sources.filter((s) => rule || !crm.rules.some((r) => r.source === s)))}
            </select>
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
            <select name="trigger_stage" defaultValue={rule?.trigger_stage}>
              {options(stages)}
            </select>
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
            Assignment and response deadlines apply to new enquiries. Tasks are due on the day a
            record enters the selected stage.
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
            <select name="channel" defaultValue={template?.channel}>
              {options(['Email', 'WhatsApp'])}
            </select>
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
