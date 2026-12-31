import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { createRequire } from 'node:module'
import { networkInterfaces } from 'node:os'
import test from 'node:test'
import { runScript } from '../packages/integrations/dist/index.js'

const { Server } = createRequire(new URL('../packages/integrations/package.json', import.meta.url))(
  'ssh2',
)
const pem = (pair) => pair.privateKey.export({ format: 'pem', type: 'pkcs1' })
const hostKey = () => pem(generateKeyPairSync('rsa', { modulusLength: 2048 }))
// The portal refuses its own loopback address, so this server listens on the outer one.
const host = Object.values(networkInterfaces())
  .flat()
  .find((x) => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254.'))?.address

test('The portal runs one script on a server over SSH', { skip: !host }, async (t) => {
  const listen = async (key) => {
    const server = new Server({ hostKeys: [key] }, (client) => {
      client.on('error', () => undefined)
      client.on('authentication', (ctx) =>
        ctx.method === 'password' && ctx.password === 'right'
          ? ctx.accept()
          : ctx.reject(['password']),
      )
      client.on('session', (accept) =>
        accept().on('exec', (accept, _, { command }) => {
          const stream = accept()
          const child = spawn('sh', ['-c', command])
          stream.pipe(child.stdin)
          child.stdout.pipe(stream, { end: false })
          child.stderr.pipe(stream.stderr, { end: false })
          child.on('close', (code) => {
            stream.exit(code)
            stream.end()
          })
        }),
      )
    })
    await new Promise((done) => server.listen(0, host, done))
    t.after(() => server.close())
    return server.address().port
  }
  const port = await listen(hostKey())
  const go = async (more, script = 'echo "== one"; echo hidden >&2; printf "last"') => {
    const lines = []
    let seen = ''
    const target = {
      ...{ host, port, user: 'root', password: 'right', privateKey: '', passphrase: '' },
      ...{ fingerprint: '', ...more },
    }
    await runScript(target, script, { line: (x) => lines.push(x), connected: (x) => (seen = x) })
    return { lines, seen }
  }
  const first = await go({})
  assert.deepEqual(first.lines, ['== one', 'last'])
  assert.match(first.seen, /^SHA256:/)
  await go({ fingerprint: first.seen })
  await assert.rejects(go({}, 'exit 3'), /installer stopped/)
  await assert.rejects(go({ password: 'wrong' }), /refused this user/)
  await assert.rejects(go({ privateKey: 'nonsense' }), /not a private key/)
  await assert.rejects(go({ host: '127.0.0.1' }), /portal itself/)
  await assert.rejects(go({ host: 'nowhere.invalid' }), /does not exist/)
  // Somebody else answers at this address now.
  const other = await listen(hostKey())
  await assert.rejects(go({ port: other, fingerprint: first.seen }), /another key/)
})
