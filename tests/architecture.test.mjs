import test from 'node:test'
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import ts from 'typescript'

const allowed = {
  'apps/web': ['ui', 'api-client', 'contracts'],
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
