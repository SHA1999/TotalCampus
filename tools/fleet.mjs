// Releases and practice servers for the Deployments page of the owner portal. See docs/fleet.md.
//   pnpm fleet keys
//   pnpm fleet image --version 1.4.0 --push ghcr.io/you/campusweave
//   pnpm fleet release --version 1.4.0 --image ghcr.io/you/campusweave@sha256:... --commit a1b2c3d --oldest 108 --notes "..."
//   pnpm fleet practice --servers 4
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { createAgent, memoryStore } from '../infra/fleet/agent/agent.mjs'
import { join as joinPortal, portal } from '../infra/fleet/agent/portal.mjs'
import { practice } from '../infra/fleet/agent/practice.mjs'
import { signRelease } from '../infra/fleet/agent/release.mjs'

const text = { type: 'string' }
const { positionals, values: v } = parseArgs({
  args: process.argv.slice(2).filter((x) => x !== '--'),
  allowPositionals: true,
  options: {
    version: text,
    image: text,
    oldest: text,
    notes: text,
    push: text,
    servers: text,
    out: text,
    commit: text,
  },
})
const home = resolve(process.env.TC_HOME || '.local/demo')
const folder = resolve(process.env.TC_RELEASE_HOME || '.local/releases')
const stop = (message) => {
  console.error(message)
  process.exit(1)
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const migrations = 'packages/database/migrations'
const files = readdirSync(migrations)
  .filter((f) => f.endsWith('.sql'))
  .sort()
const latest = parseInt(files.at(-1), 10)

function keys() {
  const secret = join(folder, 'release.key')
  if (!existsSync(secret)) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    writeFileSync(secret, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 })
    writeFileSync(join(folder, 'release.pub'), publicKey.export({ format: 'pem', type: 'spki' }))
  }
  return { secret: readFileSync(secret), open: readFileSync(join(folder, 'release.pub'), 'utf8') }
}
const need = (name, pattern, hint) =>
  pattern.test(v[name] ?? '') ? v[name] : stop(`--${name}: ${hint}`)
const semver = /^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/

// Changes that an older release may not survive. A person has to look at each before promising a way back.
const risky =
  /\b(DROP\s+(TABLE|COLUMN|FUNCTION)|RENAME|SET\s+NOT\s+NULL|ALTER\s+COLUMN\s+\w+\s+TYPE)\b/i

const commands = {
  keys() {
    keys()
    console.log(`The keys are in ${folder}.
release.key signs releases. Keep it off every server and out of Git, with a copy in a safe place.
release.pub goes into TC_HOME of the owner portal and into the folder of each agent.`)
  },
  // Builds from committed code only, so that the commit in the release is true.
  image() {
    const version = need('version', semver, 'use a version such as 1.4.0.')
    const target = need('push', /^[a-z0-9][a-z0-9.:/_-]+$/, 'name the registry and image.')
    if (git('status', '--porcelain')) stop('Commit or put aside your changes first.')
    const tag = `${target}:${version}`
    const docker = (...args) => execFileSync('docker', args, { stdio: 'inherit' })
    docker(
      ...['build', '-f', 'infra/fleet/image/Dockerfile', '-t', tag],
      ...['--build-arg', 'RELEASE=' + version, '--build-arg', 'COMMIT=' + git('rev-parse', 'HEAD')],
      '.',
    )
    docker('push', tag)
    const digests = JSON.parse(
      execFileSync('docker', ['inspect', '-f', '{{json .RepoDigests}}', tag], { encoding: 'utf8' }),
    )
    console.log('Image: ' + digests.find((d) => d.startsWith(target + '@')))
  },
  release() {
    const version = need('version', semver, 'use a version such as 1.4.0.')
    const image = need('image', /@sha256:[0-9a-f]{64}$/, 'give the image with its sha256 digest.')
    // The code that the image was built from, which need not be what is checked out here.
    const commit = git('rev-parse', '--verify', '--quiet', (v.commit ?? 'HEAD') + '^{commit}')
    const built = git('ls-tree', '--name-only', commit, migrations + '/')
      .split('\n')
      .filter((f) => f.endsWith('.sql'))
      .map((path) => {
        const name = path.slice(migrations.length + 1)
        return { path, name, n: parseInt(name, 10) }
      })
    const last = Math.max(...built.map((f) => f.n))
    // Without a promise there is no way back across a database change.
    const oldest = Number(v.oldest ?? last)
    if (!Number.isInteger(oldest) || oldest < 1 || oldest > last)
      stop(`--oldest: a number up to ${last}.`)
    for (const file of built.filter((f) => f.n > oldest))
      if (risky.test(git('show', `${commit}:${file.path}`)))
        console.warn(
          `Look at ${file.name}: it changes or removes something an older release may use.`,
        )
    const made = signRelease(
      {
        version,
        commit,
        image,
        migration: last,
        oldest,
        built: new Date().toISOString(),
        notes: (v.notes ?? '').trim(),
      },
      keys().secret,
    )
    const out = v.out ?? join(folder, `campusweave-${version}.json`)
    writeFileSync(out, JSON.stringify(made, null, 2))
    console.log(`Signed ${version} in ${out}. Add it under Deployments, Releases.`)
  },
  // Pretend servers that join the running demo, so that updates can be tried without any machine.
  async practice() {
    const api = 'http://127.0.0.1:' + (process.env.TC_API_PORT || 4010)
    const call = async (path, token, body) => {
      const answer = await fetch(api + '/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: body && JSON.stringify(body),
      }).catch(() => stop('Start the demo first with pnpm dev:local.'))
      const data = await answer.json()
      if (!answer.ok) stop(`${path}: ${data.message}`)
      return data
    }
    const { token } = await call('demo', '', { school: 'platform' })
    const { secret, open } = keys()
    writeFileSync(join(home, 'release.pub'), open)
    const names = ['Practice test server', 'Maple Grove server', 'Cedar Heights server']
    const schools = [[], ['maple'], ['cedar']]
    const total = Math.min(30, Math.max(1, Number(v.servers ?? 4) || 4))
    const fake = (version, notes, migration = latest) =>
      signRelease(
        {
          version,
          commit: git('rev-parse', 'HEAD'),
          image: 'practice/campusweave@sha256:' + '0'.repeat(64),
          migration,
          oldest: latest - 2,
          built: new Date().toISOString(),
          notes,
        },
        secret,
      )
    const known = (await call('platform/fleet', token)).releases.map((r) => r.version)
    for (const [version, notes, migration] of [
      ['1.0.0', 'The release every practice server starts with.', latest - 1],
      ['1.1.0', 'Term fees and new home pages.'],
      ['1.2.0', 'For practice: this one fails its checks.'],
    ])
      if (!known.includes(version))
        await call('platform/fleet/releases', token, fake(version, notes, migration))
    const agents = []
    for (let i = 0; i < total; i++) {
      const { code } = await call('platform/fleet/servers', token, {
        id: randomUUID(),
        version: 0,
        name: (names[i] ?? `Practice server ${i + 1}`) + ' ' + Date.now().toString(36).slice(-4),
        environment: i ? 'Live' : 'Test',
        address: '',
        schools: schools[i] ?? [],
        window: null,
        holdUntil: null,
        holdReason: '',
      })
      const identity = await joinPortal(api, code)
      const first = JSON.parse(fake('1.0.0', '', latest - 1).manifest)
      const outcome = memoryStore(null)
      agents.push(
        createAgent({
          driver: practice({ pace: 700 }),
          store: memoryStore({
            slot: 'blue',
            current: first,
            previous: null,
            schema: { migration: first.migration, oldest: first.oldest },
            retire: null,
            apps: ['ERP', 'CRM', 'HRMS', 'LMS', 'Portal'],
          }),
          outcome,
          owner: portal(identity),
          releaseKey: open,
          linger: 30000,
        }),
      )
    }
    console.log(
      `${total} practice servers have joined. Open /platform/deployments. Stop with Ctrl+C.`,
    )
    let running = true
    process.once('SIGINT', () => (running = false))
    while (running) {
      await Promise.all(agents.map((a) => a.turn().catch((err) => console.error(err.message))))
      await wait(1500)
    }
  },
}
const command = commands[positionals[0]]
if (!command) stop('Expected keys, image, release or practice. See docs/fleet.md.')
await command()
