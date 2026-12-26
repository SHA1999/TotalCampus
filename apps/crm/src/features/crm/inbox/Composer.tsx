import { Phone, Send as SendIcon } from 'lucide-react'
import { Button, Select, Form, Checkbox } from '@campus/ui'
import { Upload } from './Upload'
import type { useComposer } from './useComposer'
import type { ReplyKind } from '../replies/useReply'
export function Composer({
  model,
  reply,
}: {
  model: ReturnType<typeof useComposer>
  // Opens the prepared reply. Missing where this family cannot get an email.
  reply?: (kind: ReplyKind) => void
}) {
  const {
    send,
    lead,
    crm,
    person,
    channel,
    body,
    setBody,
    subject,
    setSubject,
    provider,
    setProvider,
    error,
    busy,
    inbound,
    setInbound,
    note,
    call,
    email,
    lines,
    live,
    fill,
    submit,
  } = model
  return (
    <Form className="compose" onSubmit={submit}>
      {model.confirmation}
      <div className="flex">
        {call ? (
          <>
            <Select
              label="Telephony provider"
              value={provider}
              onChange={(v) => setProvider(v as typeof provider)}
              options={lines}
            />
            <label className="check">
              <Checkbox name="record" disabled={!person.consent} />
              Record call
            </label>
          </>
        ) : (
          !note && (
            <Select
              label="Message template"
              placeholder="Use template"
              value=""
              options={crm.templates
                .filter((t) => t.channel === channel)
                .map((t) => ({ value: t.id, label: t.name }))}
              onChange={(id) => {
                const t = crm.templates.find((t) => t.id === id)
                if (t) {
                  setSubject(fill(t.subject))
                  setBody(fill(t.body))
                }
              }}
            />
          )
        )}
        {reply && (
          <>
            <Button type="button" variant="secondary" onClick={() => reply('answer')}>
              Answer enquiry
            </Button>
            <Button type="button" variant="secondary" onClick={() => reply('quotation')}>
              Send quotation
            </Button>
          </>
        )}
        {!live && !note && (
          <label className="check">
            <Checkbox checked={inbound} onCheckedChange={(v) => setInbound(v === true)} />
            Simulate incoming
          </label>
        )}
        {!note && <small className="push">{live ? 'Live delivery' : 'Simulation only'}</small>}
      </div>
      {(email || (channel === 'WhatsApp' && live)) && (
        <input
          aria-label="Subject"
          placeholder={email ? 'Subject' : 'Approved Meta template name, if required'}
          required={email}
          value={subject}
          maxLength={140}
          onChange={(e) => setSubject(e.target.value)}
        />
      )}
      {email && !person.email && <small>Add a guardian email in Edit contact to send email.</small>}
      {(call || channel === 'WhatsApp') && !person.phone && (
        <small>Add a mobile number in Edit lead to use this channel.</small>
      )}
      {channel === 'WhatsApp' && person.phone && !person.opted && !inbound && (
        <small>Confirm WhatsApp opt-in in Edit contact before sending.</small>
      )}
      {call && person.phone && !person.consent && (
        <small>Recording requires consent in Edit contact.</small>
      )}
      {live && channel === 'WhatsApp' && subject && (
        <small>
          Meta will send the approved template by name. The text below is a local reference.
        </small>
      )}
      <textarea
        aria-label="Message"
        rows={2}
        required={!call}
        value={body}
        placeholder={
          note ? 'Add a private note…' : call ? 'Call notes (optional)…' : 'Write a message…'
        }
        onChange={(e) => setBody(e.target.value)}
        maxLength={4000}
      />
      {error && <div role="alert">{error}</div>}
      <div className="flex">
        <Upload lead={lead} send={send} />
        <Button
          className="push"
          disabled={
            busy || (email && !person.email) || ((call || channel === 'WhatsApp') && !person.phone)
          }
        >
          {call ? <Phone size={14} /> : <SendIcon size={14} />}
          {note
            ? 'Save note'
            : inbound
              ? call
                ? 'Simulate call'
                : 'Receive demo'
              : live
                ? call
                  ? 'Place call'
                  : 'Send message'
                : call
                  ? 'Start demo call'
                  : 'Send demo'}
        </Button>
      </div>
    </Form>
  )
}
