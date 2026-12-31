import { type Interaction } from '@campus/contracts'
import { type Account } from './http'
import { type MailFile, type MailPage } from './page'
import { sendGmail } from './gmail'
import { sendWhatsApp } from './whatsapp'
import { sendTwilio } from './twilio'
import { sendExotel } from './exotel'
import { sendOutlook } from './outlook'

export async function deliver(item: Interaction, c: Account, page?: MailPage, files?: MailFile[]) {
  switch (item.provider) {
    case 'Gmail':
      return sendGmail(item, c, page, files)
    case 'WhatsApp':
      return sendWhatsApp(item, c)
    case 'Twilio':
      return sendTwilio(item, c)
    case 'Exotel':
      return sendExotel(item, c)
    case 'Outlook':
      return sendOutlook(item, c, page, files)
    default:
      throw Error('Unknown provider')
  }
}
export { Refused, Busy, type Account } from './http'
export { readMsg91, type SmsReport } from './msg91'
export { checkConnection } from './check'
export { pullGmail } from './gmail'
export { type Mail } from './mail'
export { pullOutlook, sendOutlook } from './outlook'
export { recording } from './recording'
export { equal, verifyMeta, verifyCall } from './verification'
export {
  sendCode,
  type CodeRoute,
  sandboxOutbox,
  type CodeMessage,
  type CodeDelivery,
} from './codes'
export { razorpay, razorpayEvent, sandbox, sandboxCheckout } from './razorpay'
export { cashfree, cashfreeEvent } from './cashfree'
export { checkGateway } from './checkGateway'
export type { Gateway, GatewayEvent, Payer, Headers as WebhookHeaders } from './gateway'
export { type MailFile, type MailPage } from './page'
export { sendNotification, type MessageProvider, type Outgoing } from './notify'
export { facebookLead } from './leads'
export {
  keycloak,
  KeycloakRefused,
  KeycloakUnavailable,
  type Keycloak,
  type KeycloakApp,
  type KeycloakSettings,
  type Grant,
  type Verified,
} from './keycloak'
export {
  keycloakAdmin,
  type KeycloakAdmin,
  type KeycloakCredential,
  type KeycloakEvent,
} from './keycloakAdmin'
export * from './kyc'
export * from './ai'
export * from './roads'
export * from './push'
export { runScript, SshProblem, type SshTarget } from './ssh'
export { makeBucket, dropBucket } from './r2'
