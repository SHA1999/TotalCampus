import { type Workspace } from '@campus/contracts'
import { Button, Dialog, Form } from '@campus/ui'
import { Modal, Send } from './types'
import { useEditor } from './useEditor'
import { StaffFields } from './StaffFields'
import { ContactFields } from './ContactFields'
import { PipelineFields } from './PipelineFields'
import { AutomationFields } from './AutomationFields'
import { PreferenceFields } from './PreferenceFields'

const titles = {
  contact: 'contact',
  org: 'organisation',
  deal: 'deal',
  task: 'task',
  rule: 'assignment rule',
  field: 'custom field',
  template: 'template',
  staff: 'team member',
  preference: 'connector',
}
export function CRMEditor({
  data,
  modal,
  close,
  send,
}: {
  data: Workspace
  modal: Modal
  close: () => void
  send: Send
}) {
  const model = useEditor({ data, modal, close, send })
  const { busy, submit, error, kind } = model
  const { key } = modal
  return (
    <Dialog
      title={(key ? 'Edit ' : 'New ') + titles[kind]}
      close={() => {
        if (!busy) close()
      }}
    >
      <Form onSubmit={submit}>
        <div className="grid">
          <StaffFields model={model} />
          <ContactFields model={model} />
          <PipelineFields model={model} />
          <AutomationFields model={model} />
          <PreferenceFields model={model} />
        </div>
        {error && <div role="alert">{error}</div>}
        <footer>
          <Button variant="secondary" type="button" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button disabled={busy}>Save {titles[kind]}</Button>
        </footer>
      </Form>
    </Dialog>
  )
}
