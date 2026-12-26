import { messageChannels } from '@campus/contracts'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { channelState } from './channels'
import { MessageList } from './MessageList'
import type { CRMModel } from './useCRM'

const chain = (all: readonly string[]) => all.join(', then ')

// The channels that carry messages to families, and the messages themselves.
export function MessagingTab({ model }: { model: CRMModel }) {
  const { crm, admin, edit, setTab } = model
  const { open } = useWorkspace()
  const { settings, smsUsed, waiting } = crm.messaging
  const state = channelState(crm)
  const twilio = crm.connections.find((c) => c.provider === 'Twilio')
  return (
    <>
      {waiting > 0 && (
        <p className="crm-hint" role="status">
          {waiting} {waiting === 1 ? 'message waits' : 'messages wait'} for staff to send by hand.
          <button className="text-action" onClick={() => open('Tasks')}>
            Open Tasks
          </button>
        </p>
      )}
      <section className="panel stack">
        <div className="entry">
          <div className="cell">
            <h3>Channels and SMS</h3>
            <small>
              {settings.channels.length
                ? 'Messages go by ' + chain(settings.channels) + '. The first that works is used.'
                : 'Every channel is off. Staff send each message by hand.'}
            </small>
          </div>
          {admin && edit({ kind: 'messaging' }, 'Change')}
        </div>
        {messageChannels.map((c) => {
          const on = settings.channels.includes(c)
          return (
            <div className="entry" key={c}>
              <div className="cell">
                <b>{c}</b>
                <small>
                  {!on
                    ? 'Never used for families'
                    : c === 'SMS' && settings.smsProvider === 'None'
                      ? 'No SMS service chosen'
                      : state[c].ready
                        ? 'Sent through ' + state[c].by
                        : c === 'SMS'
                          ? settings.smsProvider + ' is chosen but not live'
                          : 'No live account'}
                  {c === 'SMS' &&
                    on &&
                    ` · ${smsUsed.toLocaleString('en-IN')} of ${settings.smsLimit.toLocaleString('en-IN')} SMS used this month`}
                </small>
              </div>
              <div className="entry-actions">
                <span className={'badge ' + (!on ? 's3' : state[c].ready ? 's4' : 's1')}>
                  {!on ? 'Off' : state[c].ready ? 'Ready' : 'Not ready'}
                </span>
                {on && !state[c].ready && (
                  <button className="text-action" onClick={() => setTab('Connectors')}>
                    Connectors
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </section>
      {settings.smsProvider !== 'Twilio' && twilio?.configured && (
        <p className="crm-hint">Twilio is saved for calls only. It sends no SMS.</p>
      )}
      {crm.staffOnly &&
        (settings.smsProvider === 'None' ||
          (settings.smsProvider === 'MSG91' && !settings.codeTemplate)) && (
          <p className="crm-hint">
            Parents who sign in with a mobile number need a code by SMS.{' '}
            {settings.smsProvider === 'None'
              ? 'Choose an SMS service to send it.'
              : 'Add the MSG91 template ID for sign-in codes to send it.'}
          </p>
        )}
      <MessageList model={model} />
      <p className="crm-hint">
        Alerts about absences, fees and results have their own switches under Notifications in the
        ERP. They use the same channels and SMS service.
      </p>
    </>
  )
}
