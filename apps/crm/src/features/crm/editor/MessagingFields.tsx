import { useState } from 'react'
import { Select } from '@campus/ui'
import {
  messageCatalogue,
  messageChannels,
  placeholdersFor,
  smsProviders,
  type MessageChannel,
} from '@campus/contracts'
import type { EditorModel } from './useEditor'

const steps = ['First choice', 'Second choice', 'Third choice']

export function MessagingFields({ model }: { model: EditorModel }) {
  const { kind, crm, messageRule, check } = model
  const { settings } = crm.messaging
  const [channel, setChannel] = useState<string>(settings.channels[0] ?? 'Email')
  const [sms, setSms] = useState<string>(settings.smsProvider)
  const order = (chosen: readonly MessageChannel[], empty: string) =>
    steps.map((label, i) => (
      <label key={label}>
        {label}
        <Select
          name="channels"
          label={label}
          defaultValue={chosen[i] ?? 'none'}
          options={[{ value: 'none', label: i ? 'None' : empty }, ...messageChannels]}
        />
      </label>
    ))
  const hour = (name: 'opens' | 'closes', label: string) => (
    <label>
      {label}
      <input
        type="number"
        name={name}
        min={name === 'opens' ? 0 : 1}
        max={name === 'opens' ? 23 : 24}
        required
        defaultValue={settings[name]}
      />
    </label>
  )
  return (
    <>
      {kind === 'messaging' && (
        <>
          <strong className="full">Channels, in the order to try</strong>
          {order(settings.channels, 'None')}
          <small className="full muted">
            Choose one for only that channel. A channel you leave out is never used. Email costs
            nothing. WhatsApp and SMS are charged by Meta and the SMS service.
          </small>
          <strong className="full">SMS</strong>
          <label>
            SMS service
            <Select
              name="smsProvider"
              label="SMS service"
              value={sms}
              onChange={setSms}
              options={smsProviders.map((p) => ({
                value: p,
                label:
                  p === 'None'
                    ? 'None'
                    : p === 'MSG91'
                      ? 'MSG91 (about 25 paise each)'
                      : 'Twilio (about ₹7 each)',
              }))}
            />
          </label>
          <label>
            Monthly SMS limit
            <input
              type="number"
              name="smsLimit"
              min={0}
              max={1000000}
              required
              defaultValue={settings.smsLimit}
            />
          </label>
          {sms === 'MSG91' ? (
            <label className="full">
              MSG91 template ID for sign-in codes
              <input name="codeTemplate" maxLength={60} defaultValue={settings.codeTemplate} />
              <small className="muted">Its wording needs one variable named code.</small>
            </label>
          ) : (
            <input type="hidden" name="codeTemplate" value={settings.codeTemplate} />
          )}
          <strong className="full">Reviews and timing</strong>
          <label className="full">
            Review link
            <input
              type="url"
              name="reviewUrl"
              maxLength={300}
              placeholder="https://g.page/r/…/review"
              defaultValue={settings.reviewUrl}
            />
          </label>
          {hour('opens', 'Send reminders from hour')}
          {hour('closes', 'Until hour')}
        </>
      )}
      {kind === 'messageRule' && messageRule && (
        <>
          {check('enabled', 'Send this message', messageRule.enabled)}
          <strong className="full">Channels, in the order to try</strong>
          {order(messageRule.channels, 'School order')}
          {messageRule.kind === 'Review request' ? (
            <>
              <label className="full">
                Days after the admission
                <input
                  type="number"
                  name="delayDays"
                  min={0}
                  max={90}
                  required
                  defaultValue={messageRule.delayDays}
                />
              </label>
              <small className="full muted">
                Each family gets this once. SMS and WhatsApp go only to guardians who opted in on
                their contact.
              </small>
            </>
          ) : (
            <input type="hidden" name="delayDays" value={messageRule.delayDays} />
          )}
          <label className="full">
            Email subject
            <input
              name="subject"
              required
              minLength={3}
              maxLength={120}
              defaultValue={messageRule.subject}
            />
          </label>
          <label className="full">
            Message
            <textarea
              name="body"
              required
              minLength={3}
              maxLength={1000}
              rows={5}
              defaultValue={messageRule.body}
            />
          </label>
          <small className="full muted">
            An SMS over 160 characters is charged as two or more, and links count. Placeholders:{' '}
            {placeholdersFor(messageRule.kind)
              .map((p) => `{${p}}`)
              .join(', ')}
            . Give the MSG91 and WhatsApp templates variables with the same names.
          </small>
          <label>
            MSG91 template ID
            <input name="smsTemplate" maxLength={60} defaultValue={messageRule.smsTemplate} />
          </label>
          <label>
            WhatsApp template name
            <input
              name="whatsappTemplate"
              maxLength={100}
              defaultValue={messageRule.whatsappTemplate}
            />
          </label>
        </>
      )}
      {kind === 'testMessage' && messageRule && (
        <>
          <p className="full muted">
            Sends “{messageCatalogue[messageRule.kind].name}” with made-up details. A test SMS or
            WhatsApp message costs the same as a real one.
          </p>
          <label>
            Channel
            <Select
              name="channel"
              label="Channel"
              value={channel}
              onChange={setChannel}
              options={messageChannels}
            />
          </label>
          <label>
            {channel === 'Email' ? 'Email address' : 'Mobile number'}
            <input name="to" type={channel === 'Email' ? 'email' : 'tel'} required />
          </label>
        </>
      )}
    </>
  )
}
