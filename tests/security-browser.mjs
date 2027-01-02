import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Runs after the portal journey as the Maple Grove administrator, which leaves Portal Parent active.
export async function securityJourney({ page, button, dialog, choose, snap, openTab, totp }) {
  const password = 'samplepassphrase123'
  const admin = JSON.parse(readFileSync(join(process.env.TC_HOME, 'accounts.json'), 'utf8')).maple
  const step = () => Math.floor(Date.now() / 30000)
  const fits = async (tab) =>
    assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  // The audit log shows the portal journey's sign-ins and record changes.
  await button('Home').click()
  await button('Audit log').click()
  await page.getByRole('heading', { name: 'Audit log', exact: true }).waitFor()
  const log = page.locator('.audit-table')
  await log
    .getByText(/^Portal Parent \(portalparent\)$/)
    .first()
    .waitFor()
  await choose(page, 'Type', 'Sign-in')
  await log.getByText('Signed in').first().waitFor()
  await page.getByLabel('Username').fill('portalparent')
  await button('Filter').click()
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.audit-table tbody tr')].every((row) =>
      row.textContent.includes('portalparent'),
    ),
  )
  await snap('audit-log')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await log.getByText('Signed in').first().isVisible())
  await fits(page)
  await snap('audit-log-mobile')
  await page.setViewportSize({ width: 1440, height: 1000 })

  await button('Sessions').click()
  const end = page.getByRole('button', { name: /^End session of Portal Parent/ })
  await end.first().waitFor()
  const before = await end.count()
  assert.ok(before > 0)
  await end.first().click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'End session' }).click()
  await page.getByRole('status').filter({ hasText: 'Session ended' }).waitFor()
  await page.waitForFunction(
    (n) =>
      [...document.querySelectorAll('button')].filter((b) =>
        b.getAttribute('aria-label')?.startsWith('End session of Portal Parent'),
      ).length === n,
    before - 1,
  )
  await button('Accounts').click()
  const row = page.locator('.account-table tr').filter({ hasText: 'portalparent' })
  await row.getByText('Off').waitFor()
  await snap('audit-accounts')

  // Security: turn on two-step sign-in with the administrator's password.
  await button('Home').click()
  await button('Security').click()
  await page.getByRole('heading', { name: 'Security', exact: true }).waitFor()
  await page.getByText('This browser').waitFor()
  await button('Turn on').click()
  await dialog.getByLabel('Current password').fill('wrong password')
  await button('Continue').click()
  await dialog.getByRole('alert').filter({ hasText: 'not correct' }).waitFor()
  await dialog.getByLabel('Current password').fill(admin.password)
  await button('Continue').click()
  const key = (await dialog.getByLabel('Setup key').textContent()).replace(/\s/g, '')
  await dialog.getByLabel('Code from the app').fill(totp(key, step()))
  await dialog.getByRole('button', { name: 'Turn on', exact: true }).click()
  await dialog.getByRole('list', { name: 'Recovery codes' }).waitFor()
  // Turning it on uses up the server's current code. Read the step afterwards, because the
  // clock can pass into the next one while the request runs, and a code works only once.
  const enabled = step()
  assert.equal(await dialog.locator('.recovery-codes li').count(), 8)
  await snap('security-codes')
  await button('I have saved them').click()
  await page.locator('.badge').filter({ hasText: 'On' }).waitFor()
  await snap('security')

  // A new tab signs in with the password, then a fresh code.
  const tab = await openTab()
  const press = (name) => tab.getByRole('button', { name, exact: true }).click()
  await press(/switch schools$/)
  await tab.getByText('Sign in with a username').click()
  await tab.getByLabel('Username').fill(admin.login)
  await tab.getByLabel('Password').fill(admin.password)
  await press('Sign in')
  await tab.getByText('Two-step sign-in is on for this account.').waitFor()
  while (step() === enabled) await new Promise((r) => setTimeout(r, 500))
  await tab.getByLabel('Code').fill(totp(key, step()))
  await press('Verify and sign in')
  await tab.getByRole('button', { name: 'Open CRM', exact: true }).waitFor()
  await tab.close()

  await button('Turn off').click()
  await dialog.getByLabel('Current password').fill(admin.password)
  await dialog.getByRole('button', { name: 'Turn off', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.locator('.badge').filter({ hasText: 'Off' }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await button('Change password').isVisible())
  await fits(page)
  await snap('security-mobile')
  await page.setViewportSize({ width: 1440, height: 1000 })

  // A parent adds a recovery mobile, signs out and signs back in with a code.
  const parent = await openTab()
  const tap = (name) => parent.getByRole('button', { name, exact: true }).click()
  await tap(/switch schools$/)
  await parent.getByText('Sign in with a username').click()
  await parent.getByLabel('Username').fill('portalparent')
  await parent.getByLabel('Password').fill(password)
  await tap('Sign in')
  await tap('Security')
  await parent.getByRole('heading', { name: 'Security', exact: true }).waitFor()
  await tap('Add mobile')
  const form = parent.getByRole('dialog')
  await form.getByLabel('Mobile number').fill('12345')
  await form.getByLabel('Current password').fill(password)
  await tap('Save mobile')
  await form.getByRole('alert').filter({ hasText: '10-digit' }).waitFor()
  await form.getByLabel('Mobile number').fill('+91 98123 45678')
  await tap('Save mobile')
  await parent.getByText('Reset codes go to ••••••5678').waitFor()
  await tap(/switch schools$/)
  await tap('Sign out')
  await tap('One-time code')
  await parent.getByLabel('Mobile number, email or Student ID').fill('98123 45678')
  await tap('Send code')
  const message = await parent.locator('.sign-sandbox').textContent()
  await parent.setViewportSize({ width: 390, height: 844 })
  await fits(parent)
  await parent.screenshot({ path: '.local/sign-in-mobile-code.png' })
  await parent.getByLabel('Code').fill(message.match(/\d{6}/)[0])
  await tap('Sign in')
  await parent.getByRole('button', { name: 'Open Portal', exact: true }).waitFor()
  await parent.close()
}
