import { createHash } from 'node:crypto'

// Codes that were exchanged. Each is also useless without its verifier and ends within minutes.
const used = new Map<string, number>()
export function takeOnce(code: string, seconds: number) {
  const now = Date.now()
  for (const [key, until] of used) if (until < now) used.delete(key)
  const key = createHash('sha256').update(code).digest('base64')
  if (used.has(key)) return false
  used.set(key, now + seconds * 1000)
  return true
}
