import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { zones, shellConfig, productConfig } from '../packages/workspace/zones.mjs'
import { roleDescriptions } from '../infra/keycloak/roles.mjs'
import ts from 'typescript'

const allowed = {
  'apps/web': ['ui', 'workspace'],
  'apps/crm': ['ui', 'workspace', 'contracts', 'api-client'],
  'apps/erp': ['ui', 'workspace', 'contracts', 'api-client'],
  'apps/lms': ['ui', 'workspace', 'contracts', 'api-client'],
  'apps/hrms': ['ui', 'workspace', 'contracts', 'api-client'],
  'apps/platform': ['ui', 'workspace', 'contracts', 'api-client'],
  'apps/portal': ['ui', 'workspace', 'contracts', 'api-client'],
  'apps/mobile': ['workspace', 'contracts', 'api-client'],
  'packages/workspace': ['ui', 'contracts', 'api-client', 'monitoring'],
  'packages/monitoring': [],
  'packages/ui': [],
  'packages/api-client': ['contracts'],
  'packages/integrations': ['contracts'],
  'packages/storage': [],
  'packages/domain': ['contracts', 'database', 'integrations', 'storage', 'monitoring'],
}

for (const [root, dependencies] of Object.entries(allowed)) {
  test(root + ' respects workspace boundaries', () => {
    const files = globSync(root + '/src/**/*.{ts,tsx}')
    assert.ok(files.length)
    for (const file of files) {
      const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true)
      for (const { fileName: source } of importedFiles) {
        const message = file + ' imports ' + source
        if (source.startsWith('@campus/'))
          assert.ok(dependencies.includes(source.split('/')[1]), message)
        if (source.startsWith('.'))
          assert.ok(!relative(root, resolve(dirname(file), source)).startsWith('..'), message)
        if (source.startsWith('@/')) assert.equal(root, 'apps/web', message)
        if (root === 'apps/web' && source.startsWith('@/app/')) assert.fail(message)
      }
    }
  })
}

test('Every CSV download with records asks the server first, which checks the role and logs it', () => {
  const callers = []
  for (const file of globSync('{apps,packages}/*/src/**/*.{ts,tsx}')) {
    const name = file.replaceAll('\\', '/')
    const source = readFileSync(file, 'utf8')
    if (name === 'packages/workspace/src/lib/csv.ts') continue
    assert.doesNotMatch(source, /type: ['"]text\/csv/, name + ' uses saveCsv instead')
    if (!source.includes('saveCsv(')) continue
    callers.push(name)
    assert.match(source, /['"][a-z/]+\/download['"]/, name)
  }
  assert.equal(callers.length, 5)
})

test('Only the storage package knows a storage provider', () => {
  for (const file of globSync('{apps,packages}/*/{src,package.json}{,/**/*.{ts,tsx}}')) {
    if (file.replaceAll('\\', '/').startsWith('packages/storage/') || !/\.(tsx?|json)$/.test(file))
      continue
    assert.doesNotMatch(readFileSync(file, 'utf8'), /['"](@aws-sdk\/|oci-|minio['"])/, file)
  }
})

test('The shell owns only the launcher and proxies each product to a distinct server', async () => {
  const source = readFileSync('packages/workspace/src/layouts/navigation.ts', 'utf8')
  const expected = [...source.matchAll(/: ['"](\/[^'"]*)['"]/g)].map((m) => m[1]).sort()
  const pages = ['/']
  const publicPages = []
  const routes = await shellConfig.rewrites()
  // The phone app is served as files, not by a server of its own.
  assert.ok(routes.some((r) => r.source === '/m' && r.destination === '/m/index.html'))
  const ports = new Set([3000])
  // Every server also has its own page for someone who signed out or has no access.
  const open = 'signed-out'
  assert.equal(globSync('apps/web/src/app/**/page.tsx').length, 2)
  assert.ok(existsSync('apps/web/src/app/' + open + '/page.tsx'))
  const shell = JSON.parse(readFileSync('apps/web/package.json', 'utf8'))
  for (const [app, { port, paths }] of Object.entries(zones)) {
    const root = 'apps/' + app + '/src/app'
    const manifest = JSON.parse(readFileSync('apps/' + app + '/package.json', 'utf8'))
    assert.equal(manifest.name, '@campus/' + app)
    assert.equal(shell.dependencies[manifest.name], undefined)
    assert.ok(manifest.scripts.dev.endsWith('--port ' + port))
    assert.ok(manifest.scripts.start.endsWith('--port ' + port))
    assert.ok(!ports.has(port))
    ports.add(port)
    for (const prefix of [...paths, productConfig(app).assetPrefix.slice(1)]) {
      const pattern = '/' + prefix + '/:path*'
      assert.deepEqual(
        routes.filter((r) => r.source === pattern),
        [{ source: pattern, destination: 'http://127.0.0.1:' + port + pattern }],
      )
    }
    for (const file of globSync(root + '/**/page.tsx')) {
      const route = relative(root, dirname(file)).replaceAll('\\', '/')
      if (!route || route === open) continue
      assert.ok(paths.includes(route.split('/')[0]))
      // Families open these pages without a session, so they are not in the sidebar.
      if (/^(apply|family)(\/|$)/.test(route)) {
        assert.equal(app, 'portal')
        publicPages.push('/' + route)
        continue
      }
      pages.push('/' + route)
    }
  }
  assert.deepEqual(pages.sort(), expected)
  assert.deepEqual(publicPages.sort(), [
    '/apply/[school]',
    '/apply/[school]/enquire',
    '/apply/[school]/onboard',
    '/apply/[school]/start',
    '/apply/[school]/status',
    '/family',
    '/family/[school]',
    '/family/[school]/details',
  ])
})
test('Default dev starts shell, every product, API and worker', () => {
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'))
  const match = scripts.dev.match(/turbo run dev --concurrency=(\d+)$/)
  assert.ok(match && Number(match[1]) > Object.keys(zones).length + 4)
})
test('Every server checks the sign-in before it serves a page', () => {
  for (const app of ['web', ...Object.keys(zones)]) {
    const source = readFileSync('apps/' + app + '/src/proxy.ts', 'utf8')
    // The shell also turns away from apps that the school did not take, and then does the same.
    assert.match(source, app === 'web' ? /guardShell as proxy/ : /guard as proxy/, app)
    // Only the API, static files and the three kinds of public page are left out.
    const matcher = /matcher: \[?['"]([^'"]+)['"]/.exec(source)?.[1]
    const covered = new RegExp('^' + matcher.replaceAll('\\\\', '\\') + '$')
    // The product servers guard their own pages, also when a request comes through the shell.
    const paths = app === 'web' ? ['/'] : zones[app].paths.map((p) => '/' + p)
    for (const path of paths.filter((p) => p !== '/apply' && p !== '/family'))
      assert.ok(covered.test(path), app + ' ' + path)
    assert.ok(!covered.test('/signed-out'), app)
  }
})
test('Keycloak offers exactly the roles that the school knows', async () => {
  const { roles } = await import('../packages/contracts/dist/index.js')
  assert.deepEqual(Object.keys(roleDescriptions).sort(), [...roles].sort())
})
