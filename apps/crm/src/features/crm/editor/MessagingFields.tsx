import { useState } from 'react'
import { Checkbox, Select } from '@campus/ui'
import { messageChannels, smsProviders } from '@campus/contracts'
import type { EditorModel } from './useEditor'

const steps = ['First choice', 'Second choice', 'Third choice']

export function MessagingFields({ model }: { model: EditorModel }) {
  const { kind, crm } = model
  const { settings } = crm.messaging
  const [sms, setSms] = useState<string>(settings.smsProvider)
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
  const check = (name: string, label: string, on: boolean) => (
    <label className="check full">
      <Checkbox name={name} defaultChecked={on} />
      {label}
    </label>
  )
  return (
    <>
      {kind === 'messaging' && (
        <>
          <strong className="full">Channels, in the order to try</strong>
          {steps.map((label, i) => (
            <label key={label}>
              {label}
              <Select
                name="channels"
                label={label}
                defaultValue={settings.channels[i] ?? 'none'}
                options={[{ value: 'none', label: 'None' }, ...messageChannels]}
              />
            </label>
          ))}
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
          <strong className="full">How parents and students sign in</strong>
          {check('familyPassword', 'With a password', settings.familyPassword)}
          {check('familyCode', 'With a one-time code by SMS or email', settings.familyCode)}
          <small className="full muted">
            Both work with a mobile number, an email or the username. Keep at least one on. Staff
            always use a password.
          </small>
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
    </>
  )
}
