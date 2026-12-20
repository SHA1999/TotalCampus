// Real users, real tokens and a real browser against Keycloak in Docker. Run pnpm build first.
import test from 'node:test'
import { startStack } from './stack.mjs'
import { addMembers, apiChecks, outageChecks, signInAdmin } from './api-checks.mjs'

// "api" or "browser" runs one half.
const part = process.env.TC_KEYCLOAK_PART
test('Keycloak sign-in and authorization', { timeout: 900000 }, async (t) => {
  const stack = await startStack({ web: part !== 'api' })
  t.after(() => stack.stop(), { timeout: 60000 })
  let users
  if (part !== 'browser') {
    users = await apiChecks(t, stack)
    await outageChecks(t, stack, users)
  }
  if (part !== 'api') {
    users ??= await addMembers(stack, await signInAdmin(stack))
    const { browserChecks } = await import('./browser-checks.mjs')
    await browserChecks(t, stack, users)
  }
})
