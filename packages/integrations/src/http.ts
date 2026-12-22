export type Account = Record<string, string>
// The provider answered and said no, so nothing was sent and another channel may be tried.
export class Refused extends Error {}
// The provider asked to slow down. The same message can be sent again later.
export class Busy extends Error {}

// The provider's own reason, without any mobile number it repeats back.
export const reason = (value: unknown) =>
  (typeof value === 'string' ? value : '')
    .replace(/\+?\d[\d\s-]{7,}\d/g, '••••')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140)

export const fetchFixed = async (url: string, init: RequestInit = {}) => {
  const r = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(12000) })
  if (r.ok) return r
  if (r.status === 429) throw new Busy('Provider is busy')
  if (r.status >= 400 && r.status < 500 && r.status !== 408) {
    const body = (await r.json().catch(() => ({}))) as {
      message?: unknown
      error?: { message?: unknown }
    } | null
    throw new Refused(
      reason(body?.message) || reason(body?.error?.message) || 'Provider rejected the request',
    )
  }
  throw Error('Provider rejected the request')
}
export const basic = (a: string, b: string) =>
  'Basic ' + Buffer.from(a + ':' + b).toString('base64')
