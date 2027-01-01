// Which parts of a release a change touches, how a release is put together in a registry without building, what
// the clean-up may delete, and the rules for database changes.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { imageOf } from '../infra/fleet/agent/release.mjs'
import { forSchools, joined, parts, surplus } from '../tools/parts.mjs'
import { problems } from '../tools/migrations.mjs'
import { registry } from '../tools/registry.mjs'

// The commit as it would be with other files, without touching the checkout.
function changed(files) {
  const folder = mkdtempSync(join(tmpdir(), 'campus-index-'))
  const env = { ...process.env, GIT_INDEX_FILE: join(folder, 'index') }
  const git = (args, input) => execFileSync('git', args, { env, input, encoding: 'utf8' }).trim()
  try {
    git(['read-tree', 'HEAD'])
    for (const [path, edit] of Object.entries(files)) {
      const old = git(['ls-files', path]) ? git(['show', 'HEAD:' + path]) : ''
      const object = git(['hash-object', '-w', '--stdin'], edit(old))
      git(['update-index', '--add', '--cacheinfo', `100644,${object},${path}`])
    }
    return git(['write-tree'])
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
const more = (text) => text + '\n// A change\n'

test('A change touches only the parts that are made from it', () => {
  const before = parts('HEAD', 'node')
  const touched = (files) => {
    const old = new Set(before.map((p) => p.tag))
    return parts(changed(files), 'node')
      .filter((p) => !old.has(p.tag))
      .map((p) => p.part)
      .sort()
  }
  const names = before.map((p) => p.part)
  const everyApp = ['crm', 'erp', 'hrms', 'lms', 'platform', 'portal', 'web', 'api', 'worker']
  // What changes least lies at the bottom.
  assert.deepEqual(names, [
    ...['base', 'copies', 'modules', 'tools', ...everyApp, 'packages', 'database'],
  ])
  assert.deepEqual(touched({ 'docs/fleet.md': more, 'tests/new.test.mjs': more }), [])
  assert.deepEqual(touched({ 'apps/crm/src/app/new.tsx': more }), ['crm'])
  assert.deepEqual(touched({ 'packages/database/migrations/99999_new.sql': more }), ['database'])
  assert.deepEqual(touched({ 'packages/domain/src/fleet.ts': more }), ['api', 'packages', 'worker'])
  // The phone app is served by the shell.
  assert.deepEqual(touched({ 'apps/mobile/src/new.ts': more }), ['web'])
  assert.deepEqual(touched({ 'tools/fleet.mjs': more }), ['tools'])
  const command = (text) => text.replace('"scripts": {', '"scripts": { "new": "true",')
  assert.deepEqual(touched({ 'package.json': command }), ['tools'])
  // Every web app shares the look, and the server does not.
  assert.deepEqual(
    touched({ 'packages/ui/styles.css': more }),
    [...everyApp.filter((a) => !['api', 'worker'].includes(a)), 'packages'].sort(),
  )
  const all = touched({ 'pnpm-lock.yaml': (text) => text + '\n# new\n' })
  assert.deepEqual(all, [...everyApp, 'modules', 'packages', 'tools'].sort())
  // A new image of Node, with its security updates, is a part of its own.
  const node = parts('HEAD', 'other').filter((p, i) => p.tag !== before[i].tag)
  assert.deepEqual(
    node.map((p) => p.part),
    ['base'],
  )
})

test('A release is put together from parts that are in the registry', async () => {
  const sha = (x) => 'sha256:' + createHash('sha256').update(x).digest('hex')
  const [blobs, manifests, log] = [new Map(), new Map(), []]
  const server = createServer(async (request, answer) => {
    const url = new URL(request.url, 'http://x')
    const body = Buffer.concat(await request.toArray())
    const end = (status, headers = {}, text = '') => answer.writeHead(status, headers).end(text)
    if (url.pathname === '/token') return end(200, {}, JSON.stringify({ token: 'pass' }))
    if (request.headers.authorization !== 'Bearer pass')
      return end(401, {
        'www-authenticate': `Bearer realm="http://127.0.0.1:${server.address().port}/token",service="x"`,
      })
    const [, kind, ref] = /^\/v2\/campus\/(manifests|blobs)\/(.*)$/.exec(url.pathname)
    const from = kind === 'blobs' ? blobs : manifests
    if (request.method === 'POST')
      return end(202, { location: '/v2/campus/blobs/uploads/1?state=a' })
    if (request.method === 'PUT') {
      const digest = sha(body)
      if (kind === 'blobs') assert.equal(url.searchParams.get('digest'), digest)
      log.push(kind)
      from.set(digest, body)
      if (kind === 'manifests') from.set(ref, body)
      return end(201, { 'docker-content-digest': digest })
    }
    const found = from.get(ref)
    if (!found) return end(404)
    end(200, { 'docker-content-digest': sha(found) }, request.method === 'HEAD' ? '' : found)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  try {
    const put = (map, value, name) => {
      const text = Buffer.from(JSON.stringify(value))
      map.set(sha(text), text)
      if (name) map.set(name, text)
      return sha(text)
    }
    const part = (name, config = {}) => {
      const settings = put(blobs, {
        ...{ architecture: 'amd64', os: 'linux', config },
        rootfs: { type: 'layers', diff_ids: ['open-' + name] },
      })
      return put(
        manifests,
        {
          config: { digest: settings },
          layers: [
            { ...{ digest: name, size: 5 }, mediaType: 'application/vnd.docker.image.rootfs.diff' },
          ],
        },
        name,
      )
    }
    const base = part('base-1', { Env: ['A=1'], Cmd: ['go'] })
    part('crm-1')
    const other = { platform: { os: 'linux', architecture: 'arm64' }, digest: 'none' }
    const fits = { platform: { os: 'linux', architecture: 'amd64' }, digest: base }
    put(manifests, { manifests: [other, fits] }, 'base')

    const store = registry(`127.0.0.1:${server.address().port}/campus`)
    assert.equal(await store.find('crm-2'), null)
    assert.ok(await store.find('crm-1'))
    const images = [await store.read('base'), await store.read('crm-1')]
    const made = joined(images, {
      env: { TC_RELEASE: '1.4.0' },
      labels: { note: 'x' },
      created: '2027-01-01T00:00:00.000Z',
    })
    const digest = await store.store('1.4.0', made)
    // The settings and the list. No files.
    assert.deepEqual(log, ['blobs', 'manifests'])
    assert.equal(await store.find('1.4.0'), digest)
    const { layers, config } = await store.read('1.4.0')
    assert.deepEqual(
      layers.map((l) => l.digest),
      ['base-1', 'crm-1'],
    )
    assert.deepEqual(config.rootfs.diff_ids, ['open-base-1', 'open-crm-1'])
    assert.deepEqual(
      [config.config.Env, config.config.Cmd, config.config.Labels],
      [['A=1', 'TC_RELEASE=1.4.0'], ['go'], { note: 'x' }],
    )
    assert.equal(await store.store('1.4.1', made), digest)
  } finally {
    server.close()
  }
})

test('Only the image of the company has the owner portal', () => {
  const all = parts('HEAD', 'node')
  const left = all.filter((p) => !forSchools(all).includes(p))
  assert.deepEqual(
    left.map((p) => p.part),
    ['platform'],
  )
  const release = { image: 'school', company: 'company' }
  assert.equal(imageOf(release, ['ERP', 'Portal']), 'school')
  assert.equal(imageOf(release, ['ERP', 'Platform']), 'company')
  // Without a choice every app runs.
  assert.equal(imageOf(release, null), 'company')
  assert.equal(imageOf({ image: 'one' }, null), 'one')
})

test('The clean-up keeps six releases and everything that they are made of', async () => {
  const day = 86400000
  const now = 100 * day
  const at = (tag, days) => ({ id: tag, tags: tag ? [tag] : [], changed: now - days * day })
  const hash = (n) => n.toString(16).padStart(16, '0')
  const releases = ['1.2.0', '1.10.0', '1.9.0', '1.8.0', '1.7.0', '1.6.0', '1.5.0', '1.1.0']
  const go = await surplus(
    [
      ...releases.map((v) => at(v, 30)),
      ...['1.10.0', '1.2.0'].map((v) => at(v + '-company', 30)),
      ...[1, 2, 3, 5].map((n) => at('crm-' + hash(n), 30)),
      at('crm-' + hash(4), 2),
      at('by-hand', 30),
      at('', 30),
    ],
    {
      now,
      needed: ['crm-' + hash(1)],
      partsOf: async (tag) =>
        ({ '1.5.0': ['crm-' + hash(2)], '1.10.0-company': ['crm-' + hash(5)] })[tag] ?? [],
    },
  )
  assert.deepEqual(
    go.map((x) => x.id),
    ['1.2.0', '1.1.0', '1.2.0-company', 'crm-' + hash(3)],
  )
})

test('A database change that was made is never edited, and a new one comes last', () => {
  const before = [
    ['001_start.sql', 'a'],
    ['002_more.sql', 'b'],
  ]
  const look = (now) => problems(before, now).join(' ')
  assert.equal(look([...before, ['003_new.sql', 'c']]), '')
  assert.match(look([before[0], ['002_more.sql', 'x']]), /002_more.sql was edited/)
  assert.match(look([before[0]]), /002_more.sql was removed/)
  assert.match(look([...before, ['002_other.sql', 'c']]), /number of another file/)
  assert.match(problems([before[1]], before).join(' '), /001_start.sql comes before 2/)
  assert.match(look([...before, ['new.sql', 'c']]), /needs a name/)
})
