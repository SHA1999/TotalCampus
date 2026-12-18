import { type Account, fetchFixed, basic } from './http'

export async function recording(c: Account, provider: string, url: string) {
  const u = new URL(url)
  const twilio = provider === 'Twilio'
  if (
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    (twilio
      ? u.hostname !== 'api.twilio.com' ||
        !u.pathname.startsWith('/2010-04-01/Accounts/' + c.sid + '/Recordings/')
      : !['recordings.exotel.com', 'recordings.in.exotel.com'].includes(u.hostname))
  )
    throw Error('Invalid recording source')
  const r = await fetchFixed(url, {
    headers: { Authorization: basic(twilio ? c.sid : c.key, c.token) },
  })
  const chunks: Uint8Array[] = []
  let length = 0
  if (!r.body) throw Error('Empty audio')
  const reader = r.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > 25000000) {
      await reader.cancel()
      throw Error('Recording exceeds size limit')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}
