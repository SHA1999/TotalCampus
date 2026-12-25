import { connect, constants, type ClientHttp2Session } from 'node:http2'
import { createSign } from 'node:crypto'
import type { PhonePlatform } from '@campus/contracts'
import { reason } from './http'

// Sends alerts to phones through Google (Android) and Apple (iPhone), without a service in between.
// https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages
// https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns

export type GoogleKey = { project_id: string; client_email: string; private_key: string }
export type AppleKey = { team: string; id: string; key: string; app: string }
export type PushKeys = {
  google?: GoogleKey
  apple?: AppleKey
  // Only tests name other servers. Apple has a second one for apps that were not installed from the store.
  servers?: { googleSignIn?: string; google?: string; apple?: string }
}
export type PhoneAlert = {
  title: string
  body: string
  channel: 'bus' | 'school'
  // An alert replaces an older one with the same tag.
  tag: string
  urgent: boolean
  // How long the news is worth delivering, in seconds.
  lasts: number
  // What a tap opens.
  data: Record<string, string>
}
// 'Gone' means that this phone no longer has the app.
export type PushResult = 'Sent' | 'Gone' | 'Again' | { refused: string }

const wait = 10000
const encode = (value: string | Buffer) => Buffer.from(value).toString('base64url')
function signed(header: object, claims: object, key: string) {
  const text = encode(JSON.stringify(header)) + '.' + encode(JSON.stringify(claims))
  const signature = createSign('sha256').update(text).sign({ key, dsaEncoding: 'ieee-p1363' })
  return text + '.' + encode(signature)
}

export function pushSender({ google, apple, servers = {} }: PushKeys) {
  let googleToken: { value: string; until: number } | undefined
  let appleToken: { value: string; until: number } | undefined
  let session: ClientHttp2Session | undefined

  async function googleAccess({ client_email, private_key }: GoogleKey) {
    if (googleToken && googleToken.until > Date.now()) return googleToken.value
    const address = 'https://oauth2.googleapis.com/token'
    const now = Math.floor(Date.now() / 1000)
    const assertion = signed(
      { alg: 'RS256', typ: 'JWT' },
      {
        iss: client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: address,
        iat: now,
        exp: now + 3600,
      },
      private_key,
    )
    const r = await fetch(servers.googleSignIn ?? address, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(wait),
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    })
    if (!r.ok) throw Error('Google did not accept the key')
    const { access_token, expires_in } = (await r.json()) as {
      access_token: string
      expires_in: number
    }
    googleToken = { value: access_token, until: Date.now() + (expires_in - 300) * 1000 }
    return access_token
  }

  async function toAndroid(
    key: GoogleKey,
    address: string,
    alert: PhoneAlert,
  ): Promise<PushResult> {
    const token = await googleAccess(key)
    const server = servers.google ?? 'https://fcm.googleapis.com'
    const r = await fetch(`${server}/v1/projects/${key.project_id}/messages:send`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(wait),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          token: address,
          // The app draws the alert from these, so a tap always brings `body` back to it.
          data: {
            title: alert.title,
            message: alert.body,
            channelId: alert.channel,
            tag: alert.tag,
            body: JSON.stringify(alert.data),
          },
          android: { priority: alert.urgent ? 'HIGH' : 'NORMAL', ttl: alert.lasts + 's' },
        },
      }),
    })
    if (r.ok) return 'Sent'
    const { error } = ((await r.json().catch(() => ({}))) ?? {}) as {
      error?: { message?: string; details?: { errorCode?: string }[] }
    }
    const code = error?.details?.find((x) => x.errorCode)?.errorCode
    if (code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH') return 'Gone'
    if (r.status === 401) googleToken = undefined
    if (r.status === 401 || r.status === 429 || r.status >= 500) return 'Again'
    return { refused: reason(error?.message) || 'Google rejected the alert' }
  }

  // One connection carries every alert, as Apple asks.
  function appleSession() {
    if (session && !session.closed && !session.destroyed) return session
    const next = connect(servers.apple ?? 'https://api.push.apple.com')
    const drop = () => {
      if (session === next) session = undefined
    }
    next.on('error', drop).on('close', drop).on('goaway', drop)
    // The worker may stop while the connection is idle.
    next.unref()
    return (session = next)
  }

  async function toApple(key: AppleKey, address: string, alert: PhoneAlert): Promise<PushResult> {
    // Apple refuses a token that is older than an hour, and one that is renewed too often.
    if (!appleToken || appleToken.until < Date.now())
      appleToken = {
        value: signed(
          { alg: 'ES256', kid: key.id },
          { iss: key.team, iat: Math.floor(Date.now() / 1000) },
          key.key,
        ),
        until: Date.now() + 40 * 60000,
      }
    const stream = appleSession().request({
      [constants.HTTP2_HEADER_METHOD]: 'POST',
      [constants.HTTP2_HEADER_PATH]: '/3/device/' + address,
      authorization: 'bearer ' + appleToken.value,
      'apns-topic': key.app,
      'apns-push-type': 'alert',
      'apns-priority': alert.urgent ? '10' : '5',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + alert.lasts),
      'apns-collapse-id': alert.tag,
    })
    const { status, body } = await new Promise<{ status: number; body: string }>(
      (resolve, reject) => {
        let status = 0
        let body = ''
        stream.setEncoding('utf8')
        stream.setTimeout(wait, () => {
          stream.close(constants.NGHTTP2_CANCEL)
          reject(Error('Apple did not answer'))
        })
        stream.on('response', (headers) => (status = Number(headers[':status'])))
        stream.on('data', (text: string) => (body += text))
        stream.on('end', () => resolve({ status, body }))
        stream.on('error', reject)
        stream.end(
          JSON.stringify({
            aps: {
              alert: { title: alert.title, body: alert.body },
              sound: 'default',
              'thread-id': alert.channel,
            },
            body: alert.data,
          }),
        )
      },
    )
    if (status === 200) return 'Sent'
    let why = ''
    try {
      why = String((JSON.parse(body) as { reason?: string }).reason ?? '')
    } catch {
      // The status is enough.
    }
    if (status === 410 || why === 'BadDeviceToken' || why === 'DeviceTokenNotForTopic')
      return 'Gone'
    if (why === 'ExpiredProviderToken') appleToken = undefined
    if (!status || status === 429 || status >= 500 || why === 'ExpiredProviderToken') return 'Again'
    return { refused: reason(why) || 'Apple rejected the alert' }
  }

  return {
    ready: (platform: PhonePlatform) => !!(platform === 'ios' ? apple : google),
    async send(platform: PhonePlatform, address: string, alert: PhoneAlert): Promise<PushResult> {
      try {
        if (platform === 'ios' && apple) return await toApple(apple, address, alert)
        if (platform === 'android' && google) return await toAndroid(google, address, alert)
        return { refused: 'Alerts are not set up for this kind of phone' }
      } catch {
        // No answer. An alert that arrives twice replaces itself, so sending it again is safe.
        return 'Again'
      }
    },
    close: () => session?.close(),
  }
}
export type PushSender = ReturnType<typeof pushSender>
