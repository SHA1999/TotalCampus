import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { Budget, addressOf, bodyLimitFor, installBodyLimits, installLimits, spend, trustedProxies } =
  await import('../apps/api/dist/limits.js')
const { fastify } = createRequire(new URL('../apps/api/package.json', import.meta.url))('fastify')

// A small server with the real limits, reached the way the web server in front reaches the API.
async function server(t, env) {
  Object.assign(process.env, env)
  const app = fastify({ bodyLimit: 1000000, trustProxy: trustedProxies() })
  installBodyLimits(app)
  installLimits(app)
  for (const name of Object.keys(env)) delete process.env[name]
  app.get('/address', async (req) => ({ address: addressOf(req) }))
  app.post('/public/form', async (req) => {
    spend(req, 'test-form', 3)
    return { ok: true }
  })
  app.post('/crm', async () => ({ ok: true }))
  t.after(() => app.close())
  return app
}

test('A sender cannot choose the address its attempts are counted under', async (t) => {
  const app = await server(t, {})
  const from = (headers) => app.inject({ method: 'POST', url: '/public/form', headers })
  const seen = async (forwarded) =>
    (await app.inject({ url: '/address', headers: { 'x-forwarded-for': forwarded } })).json()
      .address
  assert.equal(await seen('203.0.113.7'), '203.0.113.7')
  assert.equal(await seen('1.2.3.4, 203.0.113.7'), '203.0.113.7')
  assert.equal(await seen('1.2.3.4, 203.0.113.7, 10.0.0.2'), '203.0.113.7')
  // Neighbouring addresses of one IPv6 connection count together.
  assert.equal(await seen('2001:db8:1:2::1'), await seen('2001:db8:1:2:ffff::9'))
  assert.notEqual(await seen('2001:db8:1:2::1'), await seen('2001:db8:1:3::1'))
  for (let i = 0; i < 6; i++)
    assert.equal(
      (await from({ 'x-forwarded-for': `198.51.100.${i}, 203.0.113.7` })).statusCode,
      i < 3 ? 200 : 429,
    )
  // Someone else is not affected.
  assert.equal((await from({ 'x-forwarded-for': '203.0.113.8' })).statusCode, 200)
})

test('A flood of invented keys never turns a new visitor away', () => {
  const budget = new Budget(60, 100)
  for (let i = 0; i < 1000; i++) assert.ok(budget.take('fake-' + i, 1))
  assert.ok(budget.take('real visitor', 1))
  assert.equal(budget.take('real visitor', 1), false)
  budget.release('real visitor')
  assert.ok(budget.take('real visitor', 1))
})

test('Each session and each address has a limit for every route', async (t) => {
  const app = await server(t, { TC_REQUESTS_PER_SESSION: '5', TC_REQUESTS_PER_ADDRESS: '20' })
  const get = (ip, session) =>
    app.inject({
      url: '/address',
      headers: { 'x-forwarded-for': ip, ...(session ? { authorization: session } : {}) },
    })
  for (let i = 0; i < 7; i++)
    assert.equal((await get('203.0.113.1', 'Bearer one')).statusCode, i < 5 ? 200 : 429)
  const refused = await get('203.0.113.1', 'Bearer one')
  assert.equal(refused.headers['retry-after'], '60')
  // A colleague behind the same school address carries on.
  assert.equal((await get('203.0.113.1', 'Bearer two')).statusCode, 200)
  for (let i = 0; i < 21; i++) await get('203.0.113.2')
  assert.equal((await get('203.0.113.2')).statusCode, 429)
  // App servers on this machine ask on behalf of everyone.
  for (let i = 0; i < 30; i++) assert.equal((await get('127.0.0.1')).statusCode, 200)
})

test('Large bodies are read only where files are sent', async (t) => {
  const app = await server(t, {})
  const post = (url, bytes) =>
    app.inject({ method: 'POST', url, payload: { a: 'x'.repeat(bytes) } })
  assert.equal((await post('/public/form', 2_000_000)).statusCode, 413)
  assert.equal((await post('/crm', 2_000_000)).statusCode, 200)
  assert.equal((await post('/crm', 8_000_000)).statusCode, 413)
  assert.equal(bodyLimitFor('/public/enquiries/:school'), 1_000_000)
  assert.equal(bodyLimitFor('/public/onboarding/:school/documents'), 7_100_000)
})

test('Work that lost a deadlock starts again, and other failures do not', async () => {
  const { undoable, onRollback } = await import('../packages/database/dist/index.js')
  const db = { transaction: (op) => op({}) }
  const failing = (code, times) => {
    const seen = { runs: 0, undone: 0 }
    const op = async (tx) => {
      onRollback(tx, async () => void seen.undone++)
      if (++seen.runs <= times) throw Object.assign(Error('Failed query'), { cause: { code } })
      return 'saved'
    }
    return { seen, run: () => undoable(db, op) }
  }
  const once = failing('40P01', 1)
  assert.equal(await once.run(), 'saved')
  assert.deepEqual(once.seen, { runs: 2, undone: 1 })
  const always = failing('40P01', 9)
  await assert.rejects(always.run())
  assert.deepEqual(always.seen, { runs: 3, undone: 3 })
  const other = failing('23505', 1)
  await assert.rejects(other.run())
  assert.deepEqual(other.seen, { runs: 1, undone: 1 })
})
