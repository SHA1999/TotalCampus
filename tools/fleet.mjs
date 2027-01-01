// Releases and practice servers for the Deployments page of the owner portal. See docs/fleet.md.
//   pnpm fleet keys
//   pnpm fleet parts --push ghcr.io/you/campusweave
//   pnpm fleet image --version 1.4.0 --push ghcr.io/you/campusweave
//   pnpm fleet tidy --push ghcr.io/you/campusweave [--delete]
//   pnpm fleet guard --since origin/work
//   pnpm fleet release --version 1.4.0 --image ghcr.io/you/campusweave@sha256:... --company ghcr.io/you/campusweave@sha256:... --commit a1b2c3d --oldest 108 --notes "..."
//   pnpm fleet practice --servers 4
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { createAgent, memoryStore } from '../infra/fleet/agent/agent.mjs'
import { join as joinPortal, portal } from '../infra/fleet/agent/portal.mjs'
import { practice } from '../infra/fleet/agent/practice.mjs'
import { signRelease } from '../infra/fleet/agent/release.mjs'
import { folder as migrations, migrations as listed, problems, risky } from './migrations.mjs'
import { companyTag, forSchools, joined, parts, surplus } from './parts.mjs'
import { registry } from './registry.mjs'

const text = { type: 'string' }
const { positionals, values: v } = parseArgs({
  args: process.argv.slice(2).filter((x) => x !== '--'),
  allowPositionals: true,
  options: {
    version: text,
    image: text,
    company: text,
    oldest: text,
    notes: text,
    push: text,
    servers: text,
    out: text,
    commit: text,
    since: text,
    delete: { type: 'boolean' },
  },
})
const home = resolve(process.env.TC_HOME || '.local/demo')
const folder = resolve(process.env.TC_RELEASE_HOME || '.local/releases')
const stop = (message) => {
  console.error(message)
  process.exit(1)
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const latest = parseInt(listed().at(-1).name, 10)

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

const partsLabel = 'campusweave.parts'
const target = () => need('push', /^[a-z0-9][a-z0-9.:/_-]+$/, 'name the registry and image.')
// The image of Node gets security updates under the same name, and a release should have them.
const wanted = async () => parts('HEAD', await registry('node').find('24-bookworm-slim'))
// Builds from committed code only, so that the commit in the release is true.
async function storeParts(to) {
  if (git('status', '--porcelain')) stop('Commit or put aside your changes first.')
  const store = registry(to)
  const all = await wanted()
  const made = []
  for (const p of all) if (!(await store.find(p.tag))) made.push(p)
  // A checkout of its own, so that a file that is edited meanwhile does not get in.
  const checkout = mkdtempSync(join(tmpdir(), 'campus-build-'))
  const docker = (...args) => execFileSync('docker', args, { cwd: checkout, stdio: 'inherit' })
  // The same for every part, so that Docker builds the code once.
  const build = [...new Set(made.flatMap((p) => p.build))].join(' ') || 'none'
  const secret = process.env.TC_FLEET_CA ? ['--secret', 'id=ca,src=' + process.env.TC_FLEET_CA] : []
  const stage = { base: 'base', copies: 'backups', modules: 'libraries' }
  git('worktree', 'add', '--detach', '--force', checkout, 'HEAD')
  try {
    for (const { part, tag } of made) {
      const name = `${to}:${tag}`
      docker(
        ...['build', '-f', 'infra/fleet/image/Dockerfile', '-t', name, '--provenance=false'],
        ...['--target', stage[part] ?? 'part', '--build-arg', 'BUILD=' + build],
        ...(stage[part] ? [] : ['--build-arg', 'PART=' + part]),
        ...[...secret, '--pull', '.'],
      )
      docker('push', '-q', name)
    }
  } finally {
    git('worktree', 'remove', '--force', checkout)
  }
  return { all, made }
}

const commands = {
  keys() {
    keys()
    console.log(`The keys are in ${folder}.
release.key signs releases. Keep it off every server and out of Git, with a copy in a safe place.
release.pub goes into TC_HOME of the owner portal and into the folder of each agent.`)
  },
  // Stores the parts that the registry does not have yet. Without --push it only names all parts.
  async parts() {
    if (!v.push) return console.log((await wanted()).map((p) => p.tag).join('\n'))
    const { all, made } = await storeParts(target())
    console.log(
      made.length
        ? `Stored ${made.length} of ${all.length} parts: ${made.map((p) => p.part).join(', ')}.`
        : `Nothing to store. All ${all.length} parts are in the registry already.`,
    )
  },
  // A release out of its parts: an image for schools, and one for the company with the owner portal too. What did not change since an earlier release is the same file in the registry
  // and on the servers.
  async image() {
    const version = need('version', semver, 'use a version such as 1.4.0.')
    const to = target()
    const store = registry(to)
    if (await store.find(version))
      stop(`Version ${version} is in the registry already. Choose the next one.`)
    const { all, made } = await storeParts(to)
    const images = new Map()
    for (const { tag } of all) images.set(tag, await store.read(tag))
    const commit = git('rev-parse', 'HEAD')
    const put = async (name, list) => {
      const files = list.map((p) => images.get(p.tag))
      const digest = await store.store(
        name,
        joined(files, {
          env: { TC_RELEASE: version },
          labels: {
            'org.opencontainers.image.version': version,
            'org.opencontainers.image.revision': commit,
            'org.opencontainers.image.source': process.env.TC_SOURCE ?? '',
            // For the clean-up, which must not delete a part that a release still uses.
            [partsLabel]: list.map((p) => p.tag).join(' '),
          },
          created: new Date(git('show', '-s', '--format=%cI', 'HEAD')).toISOString(),
        }),
      )
      return `${to}@${digest}`
    }
    // The school image comes last. Its tag says that the version is complete.
    const company = await put(companyTag(version), all)
    const school = await put(version, forSchools(all))
    const size = (list) =>
      Math.round(
        list.flatMap((p) => images.get(p.tag).layers).reduce((n, l) => n + l.size, 0) / 1e6,
      )
    console.log(`New parts: ${made.map((p) => p.part).join(', ') || 'none'}`)
    console.log(`Size: ${size(forSchools(all))} MB for a school, ${size(made)} MB new in all`)
    console.log(`School image: ${school}`)
    console.log(`Company image: ${company}`)
  },
  // Keeps the newest six releases in the GitHub registry, the one in use and five to go back to, and the parts
  // that they or the newest code use. Without --delete it only says what would go.
  async tidy() {
    const to = target()
    const [, owner, name] =
      /^ghcr\.io\/([^/]+)\/(.+)$/.exec(to) ?? stop('--push: this is for ghcr.io.')
    const list = `https://api.github.com/users/${owner}/packages/container/${encodeURIComponent(name)}/versions`
    const github = (url, options) =>
      fetch(url, {
        ...options,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: 'Bearer ' + (process.env.GITHUB_TOKEN ?? stop('Set GITHUB_TOKEN.')),
        },
      })
    const versions = []
    for (let page = 1; ; page++) {
      const answer = await github(`${list}?per_page=100&page=${page}`)
      if (!answer.ok) stop(`GitHub answered ${answer.status}: ${await answer.text()}`)
      const found = await answer.json()
      versions.push(
        ...found.map((f) => ({
          id: f.id,
          digest: f.name,
          tags: f.metadata.container.tags,
          changed: Date.parse(f.updated_at),
        })),
      )
      if (found.length < 100) break
    }
    const store = registry(to)
    const go = await surplus(versions, {
      needed: (await wanted()).map((p) => p.tag),
      partsOf: async (tag) =>
        ((await store.read(tag)).config.config.Labels?.[partsLabel] ?? '')
          .split(' ')
          .filter(Boolean),
    })
    console.log(`${versions.length} images, ${go.length} of them not needed any more.`)
    for (const { id, tags, digest } of go) {
      const named = tags.join(', ') || digest
      if (!v.delete) {
        console.log(`Would delete ${named}`)
        continue
      }
      const answer = await github(`${list}/${id}`, { method: 'DELETE' })
      console.log(answer.ok ? `Deleted ${named}` : `Could not delete ${named}: ${answer.status}`)
      if (!answer.ok) process.exitCode = 1
    }
  },
  // Stops a change to a file that databases have applied already.
  guard() {
    const at = (commit) =>
      git('ls-tree', commit, migrations + '/')
        .split('\n')
        .filter((line) => line.endsWith('.sql'))
        .map((line) => {
          const [about, path] = line.split('\t')
          return [path.slice(migrations.length + 1), about.split(' ')[2]]
        })
    const before = at(
      git('rev-parse', '--verify', '--quiet', (v.since ?? 'origin/work') + '^{commit}'),
    )
    const now = at('HEAD')
    const wrong = problems(before, now)
    const fresh = now.filter(([name]) => !before.some(([old]) => old === name))
    for (const [name] of fresh)
      console.log(
        `New: ${name}${risky.test(git('show', `HEAD:${migrations}/${name}`)) ? '. It changes or removes something that an older release may use' : ''}`,
      )
    if (wrong.length) stop(wrong.join('\n'))
    console.log(`The ${before.length} database changes from before are as they were.`)
  },
  release() {
    const version = need('version', semver, 'use a version such as 1.4.0.')
    const image = need(
      'image',
      /@sha256:[0-9a-f]{64}$/,
      'give the school image with its sha256 digest.',
    )
    const company = need(
      'company',
      /@sha256:[0-9a-f]{64}$/,
      'give the company image, which has the owner portal.',
    )
    if (company === image) stop('--company: this is the school image.')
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
        company,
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
            kept: [],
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
if (!command)
  stop('Expected keys, parts, image, tidy, guard, release or practice. See docs/fleet.md.')
await command()
