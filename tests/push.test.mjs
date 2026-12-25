import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createServer as createHttp2 } from 'node:http2'
import { pushSender } from '../packages/integrations/dist/index.js'

const pem = (key) => key.export({ type: 'pkcs8', format: 'pem' })
const google = generateKeyPairSync('rsa', { modulusLength: 2048 })
const apple = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const read = async (stream) => {
  let text = ''
  for await (const part of stream) text += part
  return text
}
const claims = (token, { publicKey }) => {
  const [head, body, signature] = token.split('.')
  const good = createVerify('sha256')
    .update(head + '.' + body)
    .verify({ key: publicKey, dsaEncoding: 'ieee-p1363' }, signature, 'base64url')
  assert.ok(good, 'The key signed this token')
  return [head, body].map((x) => JSON.parse(Buffer.from(x, 'base64url')))
}
const open = async (server) => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}

let answer = { status: 200, body: {} }
const asked = []
const googleServer = createServer(async (req, res) => {
  const text = await read(req)
  asked.push({ path: req.url, auth: req.headers.authorization, text })
  if (req.url === '/token') {
    res.end(JSON.stringify({ access_token: 'token-' + asked.length, expires_in: 3600 }))
    return
  }
  res.statusCode = answer.status
  res.end(JSON.stringify(answer.body))
})
const appleServer = createHttp2()
appleServer.on('stream', async (stream, headers) => {
  asked.push({ path: headers[':path'], headers, text: await read(stream) })
  stream.respond({ ':status': answer.status })
  stream.end(answer.body ? JSON.stringify(answer.body) : '')
})
const servers = { google: await open(googleServer), apple: await open(appleServer) }
servers.googleSignIn = servers.google + '/token'
const push = pushSender({
  google: {
    project_id: 'demo',
    client_email: 'push@example.test',
    private_key: pem(google.privateKey),
  },
  apple: { team: 'TEAM', id: 'KEY', key: pem(apple.privateKey), app: 'app.example' },
  servers,
})
after(() => {
  push.close()
  googleServer.close()
  googleServer.closeAllConnections()
  appleServer.close()
})
const alert = {
  title: 'The bus is about 8 minutes away',
  body: 'Maple Grove School',
  channel: 'bus',
  tag: 'trip-1',
  urgent: true,
  lasts: 300,
  data: { event: 'Bus near' },
}
const address = 'a'.repeat(64)

test('An Android phone gets an alert through Google with a signed-in server', async () => {
  answer = { status: 200, body: { name: 'done' } }
  assert.equal(await push.send('android', address, alert), 'Sent')
  assert.equal(await push.send('android', address, alert), 'Sent')
  const [signIn, first, second] = asked.splice(0)
  const [head, body] = claims(new URLSearchParams(signIn.text).get('assertion'), google)
  assert.equal(head.alg, 'RS256')
  assert.equal(body.iss, 'push@example.test')
  assert.equal(first.path, '/v1/projects/demo/messages:send')
  // One sign-in serves many alerts.
  assert.deepEqual([first.auth, second.auth], ['Bearer token-1', 'Bearer token-1'])
  const { message } = JSON.parse(first.text)
  assert.equal(message.token, address)
  assert.deepEqual(message.android, { priority: 'HIGH', ttl: '300s' })
  assert.deepEqual(
    { ...message.data, body: JSON.parse(message.data.body) },
    {
      title: alert.title,
      message: alert.body,
      channelId: 'bus',
      tag: 'trip-1',
      body: alert.data,
    },
  )
})

test('An iPhone gets an alert through Apple on one connection', async () => {
  answer = { status: 200 }
  assert.equal(await push.send('ios', address, alert), 'Sent')
  assert.equal(await push.send('ios', address, { ...alert, urgent: false }), 'Sent')
  const [first, second] = asked.splice(0)
  assert.equal(first.path, '/3/device/' + address)
  const { headers } = first
  assert.equal(headers['apns-topic'], 'app.example')
  assert.equal(headers['apns-collapse-id'], 'trip-1')
  assert.deepEqual([headers['apns-priority'], second.headers['apns-priority']], ['10', '5'])
  assert.ok(headers['apns-expiration'] > Date.now() / 1000 + 200)
  assert.equal(headers.authorization, second.headers.authorization)
  const [head, body] = claims(headers.authorization.replace('bearer ', ''), apple)
  assert.deepEqual([head.alg, head.kid, body.iss], ['ES256', 'KEY', 'TEAM'])
  const payload = JSON.parse(first.text)
  assert.deepEqual(payload.aps.alert, { title: alert.title, body: alert.body })
  assert.deepEqual(payload.body, alert.data)
})

test('Each answer leads to the right next step', async () => {
  const google = (status, errorCode, message) => [
    'android',
    status,
    { error: { message, details: [{ errorCode }] } },
  ]
  const apple = (status, reason) => ['ios', status, { reason }]
  for (const [[platform, status, body], expected] of [
    [google(404, 'UNREGISTERED'), 'Gone'],
    [google(400, 'INVALID_ARGUMENT', 'The message is wrong'), { refused: 'The message is wrong' }],
    [google(429, 'QUOTA_EXCEEDED'), 'Again'],
    [google(503, 'UNAVAILABLE'), 'Again'],
    [google(401), 'Again'],
    [apple(410, 'Unregistered'), 'Gone'],
    [apple(400, 'BadDeviceToken'), 'Gone'],
    [apple(400, 'PayloadTooLarge'), { refused: 'PayloadTooLarge' }],
    [apple(403, 'ExpiredProviderToken'), 'Again'],
    [apple(503, 'ServiceUnavailable'), 'Again'],
  ]) {
    answer = { status, body }
    assert.deepEqual(await push.send(platform, address, alert), expected, platform + status)
  }
  assert.equal(await pushSender({}).ready('android'), false)
  assert.deepEqual(await pushSender({}).send('ios', address, alert), {
    refused: 'Alerts are not set up for this kind of phone',
  })
})

test('A server that cannot be reached is tried again later', async () => {
  const lost = pushSender({
    google: {
      project_id: 'demo',
      client_email: 'x@example.test',
      private_key: pem(google.privateKey),
    },
    apple: { team: 'TEAM', id: 'KEY', key: pem(apple.privateKey), app: 'app.example' },
    servers: {
      googleSignIn: 'http://127.0.0.1:1',
      google: 'http://127.0.0.1:1',
      apple: 'http://127.0.0.1:1',
    },
  })
  assert.equal(await lost.send('android', address, alert), 'Again')
  assert.equal(await lost.send('ios', address, alert), 'Again')
})
