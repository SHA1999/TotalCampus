import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { clean, line, mark, within } = await import('../packages/monitoring/dist/index.js')
const { answered, metricsText, schoolNumbers } =
  await import('../packages/monitoring/dist/metrics.js')
const { installWatch, isSlow, worthALine } = await import('../apps/api/dist/watch.js')
const { installLimits } = await import('../apps/api/dist/limits.js')
const { fastify } = createRequire(new URL('../apps/api/package.json', import.meta.url))('fastify')

// Collects the lines that `work` writes to the log.
async function lines(work) {
  const real = process.stdout.write
  const found = []
  process.stdout.write = function (text, ...rest) {
    if (!String(text).startsWith('{"time"')) return real.call(this, text, ...rest)
    found.push(JSON.parse(text))
    return true
  }
  try {
    await work()
  } finally {
    process.stdout.write = real
  }
  return found
}
const secrets = ['Asha Verma', '9876543210', 'asha@example.com', 'correct horse battery']
const assertNone = (text) => {
  for (const secret of secrets) assert.ok(!text.includes(secret), secret + ' in ' + text)
}

test('A line keeps known facts only, and never the message of an error', () => {
  const err = new Error(
    'Key (phone)=(9876543210) of Asha Verma, asha@example.com\n    at apps/x.ts:1:1',
  )
  err.cause = { code: '23505', detail: 'Asha Verma' }
  const text = line('error', 'Save failed', {
    err,
    school: 'maple',
    route: '/leads/:id',
    status: 500,
    guardian: 'Asha Verma',
    body: { password: 'correct horse battery' },
  })
  assertNone(text)
  const entry = JSON.parse(text)
  assert.equal(entry.error, 'Error')
  assert.equal(entry.code, '23505')
  assert.deepEqual([entry.school, entry.route, entry.status], ['maple', '/leads/:id', 500])
  assert.deepEqual(
    Object.keys(entry).filter((key) => ['guardian', 'body', 'detail', 'message'].includes(key)),
    [],
  )
  assert.ok(!(entry.at ?? []).includes('apps/x.ts:1'), 'a message cannot pose as a place')
})

test('Text that should not be there is hidden', () => {
  assert.equal(clean('from asha@example.com'), 'from [address]')
  for (const number of ['9876543210', '+91 98765 43210', '98765-43210', '1234 5678 9012'])
    assert.equal(clean('call ' + number + ' now'), 'call [number] now')
  assert.equal(clean('Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6.eyJzdWIiOiIxMjM0.abc'), 'Bearer [secret]')
  assert.equal(clean('one\ntwo'), 'one two')
  assert.equal(clean('Database operation failed'), 'Database operation failed')
})

test('Every line of one request has its number, its school and no personal details', async (t) => {
  const app = fastify()
  installWatch(app)
  app.get('/leads/:id', async () => {
    mark('maple')
    return {}
  })
  app.post('/login', async (request, reply) => {
    mark('cedar')
    await new Promise((resolve) => setTimeout(resolve, 5))
    const { log } = await import('../packages/monitoring/dist/index.js')
    log.warn('Sign-in failed', { reason: 'Password' })
    return reply.code(401).send({})
  })
  app.get('/broken', async () => {
    throw new Error('Asha Verma')
  })
  t.after(() => app.close())
  let first, second
  const found = await lines(async () => {
    first = await app.inject('/leads/7?phone=9876543210&name=Asha%20Verma')
    second = await app.inject({
      method: 'POST',
      url: '/login',
      headers: { 'x-request-id': 'Asha Verma' },
      payload: { login: 'asha@example.com', password: 'correct horse battery' },
    })
    await app.inject('/broken')
    await app.inject('/9876543210')
  })
  assertNone(JSON.stringify(found))
  const [read, failed, refused, broken, unknown] = found
  assert.equal(read.route, '/leads/:id')
  assert.equal(read.school, 'maple')
  assert.equal(read.request, first.headers['x-request-id'])
  assert.equal(failed.event, 'Sign-in failed')
  assert.equal(failed.request, second.headers['x-request-id'])
  assert.equal(refused.request, failed.request)
  assert.equal(refused.school, 'cedar')
  assert.notEqual(read.request, refused.request)
  assert.deepEqual([broken.level, broken.status], ['error', 500])
  assert.equal(unknown.route, 'unknown')
})

test('Open bus maps leave no lines, unless they fail or are slow', () => {
  for (const route of ['/portal/buses', '/portal/students/:id/bus', '/driver/trips/:id/position']) {
    assert.equal(worthALine(route, 200, 20), false)
    assert.equal(worthALine(route, 200, 1500), true)
    assert.equal(worthALine(route, 503, 20), true)
  }
  assert.equal(worthALine('/leads', 200, 20), true)
  assert.equal(isSlow('/ai/quiz', 40000), false)
  assert.equal(isSlow('/leads', 1200), true)
})

test('A refused request is counted, without a school that nobody checked', async (t) => {
  process.env.TC_REQUESTS_PER_SESSION = '1'
  const app = fastify()
  installWatch(app)
  installLimits(app)
  delete process.env.TC_REQUESTS_PER_SESSION
  app.get('/invented', async () => ({}))
  t.after(() => app.close())
  await lines(async () => {
    for (let i = 0; i < 2; i++)
      await app.inject({ url: '/invented', headers: { authorization: 'Bearer nowhere.x' } })
  })
  const text = await metricsText()
  assert.match(text, /campus_requests_total\{school="none",outcome="refused"\} \d/)
  assert.doesNotMatch(text, /nowhere/)
})

test('Numbers of the schools: few for each school, and none for a school that is gone', async () => {
  const row = (school) => ({
    school,
    staffActive: 2,
    familiesActive: 30,
    lastUsed: null,
    messagesWaiting: 4,
    oldestWaiting: 61,
    messagesFailed: 1,
    stepsWaiting: 0,
    casesStuck: 0,
  })
  schoolNumbers([row('maple'), row('cedar')])
  schoolNumbers([row('maple')])
  answered({ school: 'maple', area: 'leads', status: 200, ms: 20, slow: false })
  // A count that did not start at 0 would hide the first failures from the alert.
  assert.match(await metricsText(), /campus_requests_total\{school="maple",outcome="failed"\} 0/)
  for (const outcome of [200, 404, 500])
    answered({ school: 'maple', area: 'leads', status: outcome, ms: 2000, slow: true })
  const text = await metricsText()
  const about = (school) => text.split('\n').filter((l) => l.includes(`school="${school}"`))
  assert.ok(text.includes('campus_messages_waiting{school="maple"} 4'))
  assert.ok(!text.includes('campus_messages_waiting{school="cedar"}'))
  assert.ok(about('maple').length <= 20, about('maple').join('\n'))
})

test('Facts of the outer work reach the lines inside', async () => {
  const [entry] = await lines(async () => {
    const { log } = await import('../packages/monitoring/dist/index.js')
    await within({ loop: 'messages' }, async () => log.error('Work failed', { school: 'maple' }))
  })
  assert.deepEqual([entry.loop, entry.school], ['messages', 'maple'])
})
