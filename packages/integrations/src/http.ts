export type Account = Record<string, string>
export const fetchFixed = async (url: string, init: RequestInit = {}) => {
  const r = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(12000) })
  if (!r.ok) throw Error('Provider rejected the request')
  return r
}
export const basic = (a: string, b: string) =>
  'Basic ' + Buffer.from(a + ':' + b).toString('base64')
