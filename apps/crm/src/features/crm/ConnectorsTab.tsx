import { Info, Mail, MessageCircle, Phone, Settings2, type LucideIcon } from 'lucide-react'
import type { Provider } from '@campus/contracts'
import type { CRMModel } from './useCRM'

type Group = {
  title: string
  note: string
  connectors: { provider: Provider; icon: LucideIcon; tone: number; about: string }[]
}
const groups: Group[] = [
  {
    title: 'Email',
    note: 'This turns on email across CampusWeave: messages from the CRM, sign-in codes, admission updates and school alerts. You need only one of these. If both are connected, automatic emails go through Gmail.',
    connectors: [
      {
        provider: 'Gmail',
        icon: Mail,
        tone: 0,
        about: 'Send email from a Google mailbox and import replies.',
      },
      {
        provider: 'Outlook',
        icon: Mail,
        tone: 4,
        about: 'Send email from a Microsoft 365 mailbox and import replies.',
      },
    ],
  },
  {
    title: 'Calls and SMS',
    note: 'This turns on phone calls to families from the CRM, and SMS across CampusWeave, such as sign-in codes and admission updates. Choose which service sends SMS in the Messaging tab.',
    connectors: [
      {
        provider: 'Twilio',
        icon: Phone,
        tone: 2,
        about: 'Calls. Connect counsellors to families, with outcomes and recordings.',
      },
      {
        provider: 'Exotel',
        icon: Phone,
        tone: 3,
        about: 'Calls. Connect counsellors to families, with outcomes and recordings.',
      },
      {
        provider: 'MSG91',
        icon: MessageCircle,
        tone: 5,
        about: 'SMS to families in India, with delivery reports. Calls are not available yet.',
      },
    ],
  },
  {
    title: 'Live messaging',
    note: 'This turns on WhatsApp chats with families from the CRM, and automatic WhatsApp messages such as admission updates.',
    connectors: [
      {
        provider: 'WhatsApp',
        icon: MessageCircle,
        tone: 1,
        about: 'Receive replies and send messages or approved templates.',
      },
    ],
  },
]

export function ConnectorsTab({ model }: { model: CRMModel }) {
  const { crm, admin, edit } = model
  return (
    <>
      <div className="connector-groups">
        {groups.map(({ title, note, connectors }) => (
          <section key={title} aria-label={title}>
            <h2>{title}</h2>
            <p className="info-note" role="note">
              <Info size={17} aria-hidden />
              <span>{note}</span>
            </p>
            <div className="connections">
              {connectors.map(({ provider, icon: Icon, tone, about }) => {
                const c = crm.connections.find((x) => x.provider === provider)
                if (!c) return null
                const [badge, state] = !c.enabled
                  ? ['s3', 'Off']
                  : c.live
                    ? ['s4', 'On']
                    : !crm.staffOnly
                      ? ['s1', 'Demo']
                      : c.configured
                        ? ['s1', 'Saved']
                        : ['s1', 'Not set up']
                const sms = provider === 'Twilio' && crm.messaging.settings.smsProvider === 'Twilio'
                return (
                  <article key={provider} className="panel">
                    <div className="flex">
                      <span className={'metric-icon tone' + tone}>
                        <Icon size={20} />
                      </span>
                      <h3>{provider}</h3>
                      <span className={'badge push ' + badge}>{state}</span>
                    </div>
                    <p>{sms ? about.replace('Calls.', 'Calls and SMS.') : about}</p>
                    <div className="flex">
                      <small>
                        {!crm.staffOnly
                          ? 'Nothing leaves this demo'
                          : !c.configured
                            ? 'Add your account to start'
                            : !c.live
                              ? 'Sending is switched off on this server'
                              : provider === 'Twilio' || provider === 'Exotel'
                                ? 'Recordings kept for ' + c.retention + ' days'
                                : 'Account saved'}
                      </small>
                      {admin && edit({ kind: 'preference', key: provider }, 'Configure')}
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      <div className="crm-hint icon-hint">
        <Settings2 size={17} />
        {crm.staffOnly
          ? 'A school administrator adds the account details with Configure. They work as soon as they are saved.'
          : 'Demo mode keeps all messages and calls local. Use fictional information only.'}
      </div>
    </>
  )
}
