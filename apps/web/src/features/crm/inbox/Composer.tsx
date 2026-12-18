import { Phone, MessageCircle, Mail, Send as SendIcon, NotebookText } from 'lucide-react'
import { channels } from '@campus/contracts'
import { Button } from '@campus/ui'
import { Upload } from '@/features/crm/inbox/Upload'
import type { useComposer } from './useComposer'
export function Composer({ model }: { model: ReturnType<typeof useComposer> }) {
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
    enabled,
    live,
    swap,
    fill,
    submit,
  } = model
  return (
    <form className="compose" onSubmit={submit}>
      <div className="tabs">
        {channels.map((ch, i) => {
          const Icon = [Mail, MessageCircle, Phone, NotebookText][i]
          return (
            <button key={ch} type="button" aria-pressed={channel === ch} onClick={() => swap(ch)}>
              <Icon size={14} />
              {ch}
            </button>
          )
        })}
      </div>
      <div className="flex">
        {call ? (
          <>
            <select
              aria-label="Telephony provider"
              value={provider}
              onChange={(e) => setProvider(e.target.value as typeof provider)}
            >
              <option>Exotel</option>
              <option>Twilio</option>
            </select>
            <label className="check">
              <input type="checkbox" name="record" disabled={!person.consent} />
              Record call
            </label>
          </>
        ) : (
          !note && (
            <select
              aria-label="Message template"
              value=""
              onChange={(ev) => {
                const t = crm.templates.find((t) => t.id === ev.target.value)
                if (t) {
                  setSubject(fill(t.subject))
                  setBody(fill(t.body))
                }
              }}
            >
              <option value="">Use template</option>
              {crm.templates
                .filter((t) => t.channel === channel)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          )
        )}
        {!live && !note && (
          <label className="check">
            <input
              type="checkbox"
              checked={inbound}
              onChange={(e) => setInbound(e.target.checked)}
            />
            Simulate incoming
          </label>
        )}
        {!note && (
          <small className="push">
            {!enabled?.enabled
              ? 'Disabled'
              : live
                ? enabled.live
                  ? 'Live delivery'
                  : 'Setup required'
                : 'Simulation only'}
          </small>
        )}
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
      {email && !person.email && <small>Add a guardian email in Edit contact to use Gmail.</small>}
      {channel === 'WhatsApp' && !person.opted && !inbound && (
        <small>Confirm WhatsApp opt-in in Edit contact before sending.</small>
      )}
      {call && !person.consent && <small>Recording requires consent in Edit contact.</small>}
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
          disabled={busy || (!note && (!enabled?.enabled || (live && !enabled.live)))}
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
    </form>
  )
}
