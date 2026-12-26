import { ChevronRight, Info } from 'lucide-react'
import { messageCatalogue, messageSteps, type MessageRule } from '@campus/contracts'
import { channelState } from './channels'
import type { CRMModel } from './useCRM'

// The automatic messages of an admission, by step. Each opens to its wording and a preview.
export function MessageList({ model }: { model: CRMModel }) {
  const { crm, admin, setModal, setTab } = model
  const { settings, rules } = crm.messaging
  const state = channelState(crm)
  const connected = settings.channels.some((c) => state[c].ready)
  const row = (r: MessageRule) => {
    const { name, when, only } = messageCatalogue[r.kind]
    const channels = (only ? [only] : r.channels.length ? r.channels : settings.channels).filter(
      (c) => settings.channels.includes(c),
    )
    const missing = [
      channels.includes('WhatsApp') &&
        state.WhatsApp.ready &&
        !r.whatsappTemplate &&
        'WhatsApp needs the name of its approved template.',
      channels.includes('SMS') &&
        state.SMS.ready &&
        settings.smsProvider === 'MSG91' &&
        !r.smsTemplate &&
        'SMS needs its MSG91 template ID.',
    ].filter((x) => typeof x === 'string')
    const about = (
      <>
        <span className="cell">
          <b>{name}</b>
          <small>
            {r.kind === 'Review request'
              ? `${r.delayDays} days after the admission is complete`
              : when}{' '}
            · {channels.join(', then ') || (only ? only + ' is off' : 'Sent by hand')}
          </small>
          {r.enabled && missing.map((m) => <small key={m}>{m}</small>)}
        </span>
        <span className={'badge ' + (r.enabled ? 's4' : 's3')}>{r.enabled ? 'On' : 'Off'}</span>
      </>
    )
    return admin ? (
      <button
        type="button"
        className="entry message-row"
        key={r.kind}
        onClick={() => setModal({ kind: 'messageRule', key: r.kind })}
      >
        {about}
        <ChevronRight size={17} aria-hidden />
      </button>
    ) : (
      <div className="entry message-row" key={r.kind}>
        {about}
      </div>
    )
  }
  return (
    <section aria-labelledby="family-messages">
      <h3 className="message-title" id="family-messages">
        Messages to families
      </h3>
      <p className="message-lead">
        Sent on their own, from a family’s first email to the end of the admission.
        {admin && ' Open one to see what the family gets, change its wording or turn it off.'}
      </p>
      {!connected && (
        <div className="info-note" role="note">
          <Info size={17} aria-hidden />
          <span>
            {settings.channels.length
              ? 'No channel is connected yet, so these wait in Tasks for staff to send by hand. '
              : 'Every channel is off, so these wait in Tasks for staff to send by hand. '}
            {admin && settings.channels.length > 0 && (
              <button type="button" className="text-action" onClick={() => setTab('Connectors')}>
                Connect a channel
              </button>
            )}
          </span>
        </div>
      )}
      <div className="panel stack">
        {messageSteps.map(({ title, kinds }) => (
          <div key={title} role="group" aria-label={title}>
            <h4 className="message-step">{title}</h4>
            {kinds.map((kind) => {
              const r = rules.find((x) => x.kind === kind)
              return r && row(r)
            })}
          </div>
        ))}
      </div>
    </section>
  )
}
