import { useState } from 'react'
import { Select, Checkbox } from '@campus/ui'
import { classOptions, stages } from '@campus/contracts'
import type { EditorModel } from './useEditor'
import { mailProvider, openChannels } from '../format'

// The enquiry form settings and the actions on a selection of leads.
export function BulkFields({ model }: { model: EditorModel }) {
  const { kind, crm, modal, check } = model
  const count = modal.leads?.length ?? 0
  const [stage, setStage] = useState('Contacted')
  const [channel, setChannel] = useState<'WhatsApp' | 'Email'>(() =>
    openChannels(crm).includes('WhatsApp') ? 'WhatsApp' : 'Email',
  )
  const provider = crm.connections.find(
    (c) => c.provider === (channel === 'Email' ? mailProvider(crm) : 'WhatsApp'),
  )
  return (
    <>
      {kind === 'capture' && (
        <>
          {check('open', 'Accept enquiries from the public form', crm.capture.open)}
          <fieldset className="full role-grid">
            <legend>Classes on the form</legend>
            {classOptions.map(({ value, label }) => (
              <label key={value} className="check">
                <Checkbox
                  name="grades"
                  value={value}
                  defaultChecked={crm.capture.grades.includes(Number(value))}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <label className="full">
            Message above the form (optional)
            <textarea name="intro" rows={3} maxLength={500} defaultValue={crm.capture.intro} />
          </label>
        </>
      )}
      {kind === 'bulkStage' && (
        <>
          <p className="full">
            {count} selected {count === 1 ? 'lead moves' : 'leads move'} to the stage you choose.
            Admitted leads stay as they are.
          </p>
          <label>
            New stage
            <Select
              name="stage"
              value={stage}
              onChange={setStage}
              options={stages.filter((s) => s !== 'Admitted')}
            />
          </label>
          {stage === 'Lost' && (
            <label>
              Why were they lost?
              <input
                name="lostReason"
                required
                maxLength={140}
                placeholder="Chose another school"
              />
            </label>
          )}
        </>
      )}
      {kind === 'broadcast' && (
        <>
          <p className="full">
            Each of the {count} selected leads gets its own message. Leads without WhatsApp opt-in
            or an email address are skipped and listed.
          </p>
          <label>
            Channel
            <Select
              name="channel"
              value={channel}
              onChange={(v) => setChannel(v as 'WhatsApp' | 'Email')}
              options={(['WhatsApp', 'Email'] as const).filter((c) =>
                openChannels(crm).includes(c),
              )}
            />
          </label>
          <label>
            {channel === 'Email' ? 'Subject' : 'Approved template name (for live sending)'}
            <input name="subject" maxLength={140} required={channel === 'Email'} />
          </label>
          <label className="full">
            Message
            <textarea
              name="body"
              rows={5}
              required
              maxLength={4000}
              defaultValue={'Dear {{guardian}}, '}
            />
          </label>
          <small className="full muted">
            {'{{guardian}}'} and {'{{student}}'} are filled in for each family.
          </small>
          {provider?.live && check('live', 'Send for real through ' + provider.provider, true)}
        </>
      )}
    </>
  )
}
