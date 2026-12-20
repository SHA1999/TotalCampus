import test from 'node:test'
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { zones, shellConfig, productConfig } from '../packages/workspace/zones.mjs'
import ts from 'typescript'

const allowed = {
  'apps/web': ['ui', 'workspace'],
  'apps/crm': ['ui', 'workspace', 'contracts', 'api-client'],
  'apps/erp': ['ui', 'workspace', 'contracts', 'api-client'],
  'apps/lms': ['ui', 'workspace', 'contracts', 'api-client'],
  'apps/hrms': ['ui', 'workspace', 'contracts', 'api-client'],
  'apps/portal': ['ui', 'workspace', 'contracts', 'api-client'],
  'packages/workspace': ['ui', 'contracts', 'api-client'],
  'packages/ui': [],
  'packages/api-client': ['contracts'],
  'packages/integrations': ['contracts'],
  'packages/domain': ['contracts', 'database', 'integrations'],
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

test('The shell owns only the launcher and proxies each product to a distinct server', async () => {
  const source = readFileSync('packages/workspace/src/layouts/navigation.ts', 'utf8')
  const expected = [...source.matchAll(/: ['"](\/[^'"]*)['"]/g)].map((m) => m[1]).sort()
  const pages = ['/']
  const publicPages = []
  const routes = await shellConfig.rewrites()
  const ports = new Set([3000])
  assert.equal(globSync('apps/web/src/app/**/page.tsx').length, 1)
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
      if (!route) continue
      assert.ok(paths.includes(route.split('/')[0]))
      // Families open the application pages without a session, so they are not in the sidebar.
      if (route.startsWith('apply/')) {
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
    '/apply/[school]/activate',
    '/apply/[school]/enquire',
    '/apply/[school]/onboard',
    '/apply/[school]/status',
  ])
})
test('Default dev starts shell, every product, API and worker', () => {
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'))
  const match = scripts.dev.match(/turbo run dev --concurrency=(\d+)$/)
  assert.ok(match && Number(match[1]) > Object.keys(zones).length + 3)
})
