import test from 'node:test'
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { describeApi } from '../tools/reference-api.mjs'

const { document, gaps } = await describeApi()

test('Every route of the API is in the reference', () => {
  const written = globSync('apps/api/src/*.controller.ts')
    .map((file) => readFileSync(file, 'utf8').match(/@(Get|Post|Put|Patch|Delete)\(/g)?.length ?? 0)
    .reduce((a, b) => a + b, 0)
  const described = Object.values(document.paths).flatMap((path) => Object.keys(path))
  assert.ok(written > 300)
  assert.equal(described.length, written)
})

test('A request shows the contract that checks it', () => {
  // Outside services and Keycloak decide what they send, and the practice payment has one word.
  const known = /^(GET|POST) (\/hooks\/|\/auth\/|\/public\/onboarding\/:school\/sandbox-pay)/
  assert.deepEqual(
    gaps.filter((gap) => !known.test(gap)),
    [],
  )
  const body = (path) => document.paths[path].post.requestBody.content
  const { schemas } = document.components
  assert.equal(
    body('/erp/receipts')['application/json'].schema.$ref,
    '#/components/schemas/receiptCommand',
  )
  assert.ok(schemas.receiptCommand.required.includes('amount'))
  // The contract is checked inside a function that a shared helper calls.
  assert.equal(
    body('/ai/connect')['application/json'].schema.$ref,
    '#/components/schemas/aiConnectCommand',
  )
  assert.ok(body('/photos/{who}')['application/octet-stream'])
})

test('Sign-in is marked where a route needs it', () => {
  assert.equal(document.paths['/erp/receipts'].post.security.length, 2)
  assert.equal(document.paths['/health'].get.security.length, 0)
  assert.equal(document.paths['/public/schools/{code}'].get.security.length, 0)
})
