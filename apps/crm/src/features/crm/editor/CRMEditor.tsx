import { type Workspace } from '@campus/contracts'
import { Button, Dialog, Form } from '@campus/ui'
import { Modal, Send } from './types'
import { useEditor } from './useEditor'
import { StaffFields } from './StaffFields'
import { ContactFields } from './ContactFields'
import { PipelineFields } from './PipelineFields'
import { AutomationFields } from './AutomationFields'
import { PreferenceFields } from './PreferenceFields'
import { BulkFields } from './BulkFields'
import { GrowthFields } from './GrowthFields'

const titles = {
  contact: 'contact',
  org: 'organisation',
  deal: 'deal',
  task: 'task',
  rule: 'assignment rule',
  stageTask: 'stage automation',
  away: 'away dates',
  reassign: 'owner',
  hours: 'response hours',
  merge: 'merge',
  capture: 'enquiry form',
  bulkStage: 'stage',
  broadcast: 'and send',
  campaign: 'campaign',
  sequence: 'sequence',
  visit: 'visit',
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
      title={
        kind === 'reassign'
          ? 'Change owner'
          : kind === 'away'
            ? 'Mark as away'
            : kind === 'merge'
              ? 'Merge duplicate leads'
              : kind === 'hours'
                ? 'Response hours'
                : kind === 'capture'
                  ? 'Enquiry form'
                  : kind === 'bulkStage'
                    ? 'Change stage'
                    : kind === 'broadcast'
                      ? 'Send a message'
                      : kind === 'visit' && !key
                        ? 'Book a visit'
                        : (key ? 'Edit ' : 'New ') + titles[kind]
      }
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
          <BulkFields model={model} />
          <GrowthFields model={model} />
        </div>
        {error && <div role="alert">{error}</div>}
        <footer>
          <Button variant="secondary" type="button" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button disabled={busy}>
            {kind === 'broadcast'
              ? 'Send to ' + (modal.leads?.length ?? 0) + ' leads'
              : 'Save ' + titles[kind]}
          </Button>
        </footer>
      </Form>
    </Dialog>
  )
}
