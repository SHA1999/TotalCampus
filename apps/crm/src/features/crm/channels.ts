import type { MessageChannel, Provider } from '@campus/contracts'
import type { CRMData } from './records'

// The account that carries each channel, and whether it can send now.
export function channelState(crm: Pick<CRMData['crm'], 'connections' | 'messaging'>) {
  const { smsProvider } = crm.messaging.settings
  const ready = (provider: Provider) => {
    const c = crm.connections.find((x) => x.provider === provider)
    return !!c?.enabled && c.live
  }
  const mail = ready('Gmail') ? 'Gmail' : ready('Outlook') ? 'Outlook' : ''
  const state: Record<MessageChannel, { by: string; ready: boolean }> = {
    WhatsApp: { by: ready('WhatsApp') ? 'WhatsApp Business' : '', ready: ready('WhatsApp') },
    Email: { by: mail, ready: !!mail },
    SMS: {
      by: smsProvider === 'None' ? '' : smsProvider,
      ready: smsProvider !== 'None' && ready(smsProvider),
    },
  }
  return state
}
