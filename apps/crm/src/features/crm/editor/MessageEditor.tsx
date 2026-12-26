import { useRef, useState } from 'react'
import {
  messageCatalogue,
  messageChannels,
  placeholderNames,
  placeholdersFor,
  type MessageRule,
} from '@campus/contracts'
import { Select } from '@campus/ui'
import type { EditorModel } from './useEditor'
import { MessagePreview } from './MessagePreview'

const steps = ['First choice', 'Second choice', 'Third choice']

// One automatic message: its wording and channels, beside what the family gets.
export function MessageEditor({ model, rule }: { model: EditorModel; rule: MessageRule }) {
  const { settings } = model.crm.messaging
  const { needs, only } = messageCatalogue[rule.kind]
  const [subject, setSubject] = useState(rule.subject)
  const [body, setBody] = useState(rule.body)
  const [own, setOwn] = useState(rule.channels.length ? 'own' : 'school')
  const [smsTemplate, setSmsTemplate] = useState(rule.smsTemplate)
  const [whatsappTemplate, setWhatsappTemplate] = useState(rule.whatsappTemplate)
  const bodyField = useRef<HTMLTextAreaElement>(null)
  const subjectField = useRef<HTMLInputElement>(null)
  // Details go into the field that was typed in last.
  const [typing, setTyping] = useState<'subject' | 'body'>('body')
  const insert = (name: string) => {
    const [field, change] =
      typing === 'subject' ? [subjectField.current, setSubject] : [bodyField.current, setBody]
    if (!field) return
    const from = field.selectionStart ?? field.value.length
    const text = `{${name}}`
    const next = field.value.slice(0, from) + text + field.value.slice(field.selectionEnd ?? from)
    if (next.length > field.maxLength) return
    change(next)
    // The caret can move only once the new text is in the field.
    requestAnimationFrame(() => {
      field.focus()
      field.setSelectionRange(from + text.length, from + text.length)
    })
  }
  const whatsapp = !only && settings.channels.includes('WhatsApp')
  const msg91 = !only && settings.channels.includes('SMS') && settings.smsProvider === 'MSG91'
  return (
    <div className="grid dialog-panes message-panes">
      <div className="dialog-main">
        {model.check('enabled', 'Send this message', rule.enabled)}
        {rule.kind === 'Review request' ? (
          <label className="full">
            Days after the admission
            <input
              type="number"
              name="delayDays"
              min={0}
              max={90}
              required
              defaultValue={rule.delayDays}
            />
            <small className="muted">
              Each family gets this once. SMS and WhatsApp go only to guardians who opted in on
              their contact.
            </small>
          </label>
        ) : (
          <input type="hidden" name="delayDays" value={rule.delayDays} />
        )}
        <label className="full">
          Email subject
          <input
            ref={subjectField}
            name="subject"
            required
            minLength={3}
            maxLength={120}
            value={subject}
            onFocus={() => setTyping('subject')}
            onChange={(e) => setSubject(e.target.value)}
          />
        </label>
        <label className="full">
          Message
          <textarea
            ref={bodyField}
            name="body"
            required
            minLength={3}
            maxLength={1000}
            rows={7}
            value={body}
            onFocus={() => setTyping('body')}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <div className="full message-details" role="group" aria-label="Add a detail">
          <small className="muted">
            Add a detail. It is filled in for each family
            {needs.length > 0 && `, and {${needs[0]}} has to stay in the message`}.
          </small>
          <div>
            {placeholdersFor(rule.kind).map((p) => (
              <button type="button" key={p} title={`{${p}}`} onClick={() => insert(p)}>
                {placeholderNames[p] ?? p}
              </button>
            ))}
          </div>
        </div>
        {only ? (
          <small className="full muted">
            Goes by {only}, once to each address. Newsletters, automatic emails and people whose
            address is already on a lead do not get it. If you add the application form link, it
            shows only while online applications are open.
          </small>
        ) : (
          <label className="full">
            Send by
            <Select
              label="Send by"
              value={own}
              onChange={setOwn}
              options={[
                {
                  value: 'school',
                  label: `The school’s channels (${settings.channels.join(', then ') || 'none on'})`,
                },
                { value: 'own', label: 'Channels chosen for this message' },
              ]}
            />
          </label>
        )}
        {!only &&
          own === 'own' &&
          steps.map((label, i) => (
            <label key={label}>
              {label}
              <Select
                name="channels"
                label={label}
                defaultValue={rule.channels[i] ?? (i ? 'none' : settings.channels[0])}
                options={[...(i ? [{ value: 'none', label: 'None' }] : []), ...messageChannels]}
              />
            </label>
          ))}
        {(whatsapp || msg91) && (
          <small className="full muted">
            {[whatsapp && 'WhatsApp', msg91 && 'MSG91'].filter(Boolean).join(' and ')} sends the
            wording approved for the school’s own account. Keep it the same as above, with the same
            details.
          </small>
        )}
        {msg91 ? (
          <label>
            MSG91 template ID
            <input
              name="smsTemplate"
              maxLength={60}
              value={smsTemplate}
              onChange={(e) => setSmsTemplate(e.target.value)}
            />
          </label>
        ) : (
          <input type="hidden" name="smsTemplate" value={smsTemplate} />
        )}
        {whatsapp ? (
          <label>
            WhatsApp template name
            <input
              name="whatsappTemplate"
              maxLength={100}
              value={whatsappTemplate}
              onChange={(e) => setWhatsappTemplate(e.target.value)}
            />
          </label>
        ) : (
          <input type="hidden" name="whatsappTemplate" value={whatsappTemplate} />
        )}
      </div>
      <MessagePreview
        crm={model.crm}
        kind={rule.kind}
        draft={{ subject, body, smsTemplate, whatsappTemplate }}
      />
    </div>
  )
}
