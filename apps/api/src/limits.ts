import { HttpException } from '@nestjs/common'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { createHash } from 'node:crypto'

// Counts attempts per key for a fixed time. One process keeps its own counts. Behind several API
// processes each allows the full number, so move the counts to a shared store before scaling out.
export class Budget {
  private entries = new Map<string, { count: number; until: number }>()
  constructor(
    private seconds: number,
    private room = 20000,
  ) {}
  // True while the key is within its limit. The oldest key makes room for a new one, so a flood of
  // invented keys never turns anyone else away.
  take(key: string, limit: number) {
    const now = Date.now()
    let entry = this.entries.get(key)
    if (entry && entry.until <= now) {
      this.entries.delete(key)
      entry = undefined
    }
    if (!entry) {
      if (this.entries.size >= this.room) this.entries.delete(this.entries.keys().next().value!)
      this.entries.set(key, (entry = { count: 0, until: now + this.seconds * 1000 }))
    }
    if (entry.count >= limit) return false
    entry.count++
    return true
  }
  release(key: string) {
    this.entries.delete(key)
  }
}

// Fastify reads the sender's address from X-Forwarded-For, starting at the end that our own proxies
// wrote. Text that a sender puts at the front is ignored. A home connection owns a whole IPv6 /64.
export const trustedProxies = () =>
  (process.env.TC_TRUSTED_PROXIES || 'loopback,linklocal,uniquelocal')
    .split(',')
    .map((x) => x.trim())
// The whole address, for the audit log.
export const senderOf = (req: { ip?: string }) =>
  (req.ip ?? '').replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '')
export function addressOf(req: { ip?: string }) {
  const ip = senderOf(req)
  if (!ip.includes(':')) return ip || 'unknown'
  const [head, tail] = ip.split('::')
  const start = head ? head.split(':') : []
  const end = tail ? tail.split(':') : []
  const middle =
    tail === undefined ? [] : Array(Math.max(0, 8 - start.length - end.length)).fill('0')
  return [...start, ...middle, ...end].slice(0, 4).join(':') + '::/64'
}

// Pages that need no sign-in. Each address gets a small number of attempts for each kind of step.
const open = new Budget(600)
export function spend(req: { ip?: string }, kind: string, limit: number) {
  if (!open.take(kind + ':' + addressOf(req), limit))
    throw new HttpException('Too many attempts. Wait ten minutes and try again.', 429)
}

const perMinute = (name: string, usual: number) => {
  const value = Number(process.env[name])
  return Number.isInteger(value) && value > 0 ? value : usual
}
// A whole school can share one address, so an address may send far more than one person.
export function installLimits(server: FastifyInstance) {
  const people = new Budget(60)
  const addresses = new Budget(60)
  const perPerson = perMinute('TC_REQUESTS_PER_SESSION', 600)
  const perAddress = perMinute('TC_REQUESTS_PER_ADDRESS', 6000)
  server.addHook('onRequest', async (request, reply) => {
    const address = addressOf(request)
    // App servers on this machine ask who is signed in on behalf of everyone.
    const local = address === '::1' || address === '0:0:0:0::/64' || address.startsWith('127.')
    const session = request.headers.authorization ?? request.headers.cookie
    if (
      (local || addresses.take(address, perAddress)) &&
      (!session || people.take(createHash('sha256').update(session).digest('base64'), perPerson))
    )
      return
    return reply
      .code(429)
      .headers({ 'Cache-Control': 'private, no-store', 'Retry-After': '60' })
      .send({ statusCode: 429, message: 'Too many requests. Wait a minute and try again.' })
  })
}

// Only these routes take files or long lists. Everything else is refused before it is read.
const large: [RegExp, number][] = [
  [/^\/crm$/, 7_100_000],
  [/^\/imports$/, 7_100_000],
  [/^\/leads\/imports(\/check)?$/, 7_100_000],
  [/^\/public\/onboarding\/:school\/documents$/, 7_100_000],
  [/^\/onboarding\/:id\/documents$/, 7_100_000],
  [/^\/photos\/:who$/, 5_000_000],
  [/^\/hrms\/staff\/:id\/documents\/:doc\/file$/, 5_000_000],
  [/^\/school\/logo$/, 1_000_000],
  [/^\/learning\/files\/:id\/parts\/:part$/, 5_000_000],
]
export const bodyLimitFor = (url: string) =>
  large.find(([path]) => path.test(url))?.[1] ?? 1_000_000
export function installBodyLimits(server: FastifyInstance) {
  server.addHook('onRoute', (route) => {
    route.bodyLimit = bodyLimitFor(route.url)
  })
}
export type Visitor = Pick<FastifyRequest, 'ip'>
