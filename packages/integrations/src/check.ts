import type { Provider } from '@campus/contracts'
import { basic, fetchFixed, type Account } from './http'
import { google } from './gmail'
import { microsoft } from './outlook'

// Signs in with an account and sends nothing. Throws as a send would. Says false when we cannot tell:
// Exotel and MSG91 have no harmless request we have been able to confirm.
export async function checkConnection(provider: Provider, c: Account) {
  switch (provider) {
    case 'Gmail':
      await google(c)
      return true
    case 'Outlook':
      await microsoft(c)
      return true
    case 'Twilio':
      await fetchFixed('https://api.twilio.com/2010-04-01/Accounts/' + c.sid + '.json', {
        headers: { Authorization: basic(c.sid, c.token) },
      })
      return true
    case 'WhatsApp':
      await fetchFixed('https://graph.facebook.com/' + c.version + '/' + c.phoneId + '?fields=id', {
        headers: { Authorization: 'Bearer ' + c.token },
      })
      return true
    default:
      return false
  }
}
