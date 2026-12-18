import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { type Account } from './http'

export const equal = (a: string, b: string) =>
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest())
export function verifyMeta(c: Account, raw: Buffer, signature: string) {
  return equal('sha256=' + createHmac('sha256', c.appSecret).update(raw).digest('hex'), signature)
}
export function verifyCall(c: Account, provider: string, id: string, body: Account, proof: string) {
  if (provider === 'Exotel')
    return equal(createHmac('sha256', c.secret).update(id).digest('hex'), proof)
  const source =
    c.callback +
    '/' +
    id +
    Object.keys(body)
      .sort()
      .map((k) => k + body[k])
      .join('')
  return equal(createHmac('sha1', c.token).update(source).digest('base64'), proof)
}
