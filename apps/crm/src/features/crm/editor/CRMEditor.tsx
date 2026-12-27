import type { CRMData } from '../records'
import { LoaderCircle } from 'lucide-react'
import { messageCatalogue } from '@campus/contracts'
import { Button, Dialog, Form } from '@campus/ui'
import { Modal, Send } from './types'
import { useEditor } from './useEditor'
import { StaffFields } from './StaffFields'
import { ContactFields } from './ContactFields'
import { PipelineFields } from './PipelineFields'
import { AutomationFields } from './AutomationFields'
import { PreferenceFields } from './PreferenceFields'
import { MessagingFields } from './MessagingFields'
import { MessageEditor } from './MessageEditor'
import { BulkFields } from './BulkFields'
import { GrowthFields } from './GrowthFields'
import { AnswerFields } from './AnswerFields'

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
  support: 'requests from families',
  merge: 'merge',
  capture: 'enquiry form',
  bulkStage: 'stage',
  broadcast: 'and send',
  campaign: 'campaign',
  sequence: 'sequence',
  visit: 'visit',
  field: 'custom field',
  template: 'template',
  answer: 'answer',
  staff: 'team member',
  preference: 'connector',
  messaging: 'channels and SMS',
  messageRule: 'message',
}
// Editors with more than a screen of fields at the usual width.
const long = ['contact', 'answer', 'rule', 'stageTask', 'sequence', 'staff', 'messaging']

export function CRMEditor({
  data,
  modal,
  close,
  send,
}: {
  data: CRMData
  modal: Modal
  close: () => void
  send: Send
}) {
  const model = useEditor({ data, modal, close, send })
  const { busy, submit, error, kind } = model
  const { key } = modal
  return (
    <Dialog
      size={kind === 'messageRule' ? 'large' : long.includes(kind) ? 'wide' : undefined}
      title={
        kind === 'reassign'
          ? 'Change owner'
          : kind === 'messaging'
            ? 'Channels and SMS'
            : kind === 'messageRule'
              ? ((model.messageRule && messageCatalogue[model.messageRule.kind].name) ?? '')
              : kind === 'away'
                ? 'Mark as away'
                : kind === 'merge'
                  ? 'Merge duplicate leads'
                  : kind === 'hours'
                    ? 'Response hours'
                    : kind === 'support'
                      ? 'Requests from families'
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
        {model.messageRule ? (
          <MessageEditor model={model} rule={model.messageRule} />
        ) : (
          <div className={long.includes(kind) ? 'grid thirds' : 'grid'}>
            <StaffFields model={model} />
            <ContactFields model={model} />
            <PipelineFields model={model} />
            <AutomationFields model={model} />
            <PreferenceFields model={model} />
            <MessagingFields model={model} />
            <BulkFields model={model} />
            <GrowthFields model={model} />
            <AnswerFields model={model} />
          </div>
        )}
        {error && <div role="alert">{error}</div>}
        <footer>
          <Button variant="secondary" type="button" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button disabled={busy} aria-busy={busy || undefined}>
            {busy && <LoaderCircle className="spin" size={16} aria-hidden />}
            {kind === 'broadcast'
              ? busy
                ? 'Sending…'
                : 'Send to ' + (modal.leads?.length ?? 0) + ' leads'
              : busy
                ? 'Saving…'
                : 'Save ' + titles[kind]}
          </Button>
        </footer>
      </Form>
    </Dialog>
  )
}
