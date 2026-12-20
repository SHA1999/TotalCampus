import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

// Every use case in the catalogue has exactly one browser test with the same ID, and the reverse.
test('every use case in docs/use-cases.md has a Playwright test', () => {
  const catalogue = [
    ...readFileSync('docs/use-cases.md', 'utf8').matchAll(/^### ([A-Z]+-\d{2}) /gm),
  ].map((m) => m[1])
  const specs = readdirSync('tests/e2e').filter((f) => f.endsWith('.spec.mjs'))
  const tests = specs.flatMap((f) =>
    [...readFileSync('tests/e2e/' + f, 'utf8').matchAll(/useCase\(\s*'([A-Z]+-\d{2})'/g)].map(
      (m) => m[1],
    ),
  )
  const duplicates = (list) => list.filter((id, i) => list.indexOf(id) !== i)
  assert.deepEqual(duplicates(catalogue), [], 'use cases listed twice')
  assert.deepEqual(duplicates(tests), [], 'use cases tested twice')
  assert.deepEqual(
    catalogue.filter((id) => !tests.includes(id)),
    [],
    'use cases without a test',
  )
  assert.deepEqual(
    tests.filter((id) => !catalogue.includes(id)),
    [],
    'tests without a use case',
  )
  assert.ok(catalogue.length >= 80)
})
