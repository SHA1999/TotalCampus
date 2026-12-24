import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { password } from './harness.mjs'

const step = () => Math.floor(Date.now() / 30000)
// The school administrator's own sign-in, made when the demo database is seeded.
const administrator = () =>
  JSON.parse(readFileSync(join(process.env.TC_HOME, 'accounts.json'), 'utf8')).maple
const totp = async () => (await import('../../packages/domain/dist/index.js')).totp

export default function securityUseCases(useCase) {
  useCase('SEC-01', 'Review the audit log', async ({ openTab }) => {
    const { page, button, press, choose, fits } = await openTab()
    await press('Audit log')
    await page.getByRole('heading', { name: 'Audit log', exact: true }).waitFor()
    const log = page.locator('.audit-table')
    await log.getByText('memberships portalparent').first().waitFor()
    await choose(page, 'Type', 'Sign-in')
    await log.getByText('Signed in').first().waitFor()
    await page.getByLabel('Username').fill('portalparent')
    await button('Filter').click()
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.audit-table tbody tr')].every((row) =>
        row.textContent.includes('portalparent'),
      ),
    )
    const [file] = await Promise.all([page.waitForEvent('download'), press('Download CSV')])
    assert.equal(file.suggestedFilename(), 'audit-log.csv')
    await page.getByRole('status').filter({ hasText: 'downloaded' }).waitFor()
    await page.getByLabel('Username').fill('')
    await button('Filter').click()
    await choose(page, 'Type', 'Download')
    await log.getByText('filters: Sign-in, username portalparent').first().waitFor()
    await log
      .getByText(/^IP address: /)
      .first()
      .waitFor()
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/audit.png' })
    await choose(page, 'Type', 'Sign-in')
    await log.getByText('Signed in').first().waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    assert.ok(await log.getByText('Signed in').first().isVisible())
    await fits('Audit log')
  })

  useCase('SEC-02', 'End a member’s session from another device', async ({ openTab }) => {
    const parent = await openTab()
    await parent.signIn('portalparent')
    await parent.button('Open Portal').waitFor()
    const { page, press, confirm } = await openTab()
    await press('Audit log')
    await press('Sessions')
    const end = page.getByRole('button', { name: /^End session of Portal Parent/ })
    await end.first().waitFor()
    const before = await end.count()
    await end.first().click()
    await confirm.getByRole('button', { name: 'End session' }).click()
    await page.getByRole('status').filter({ hasText: 'Session ended' }).waitFor()
    await page.waitForFunction(
      (n) =>
        [...document.querySelectorAll('button')].filter((b) =>
          b.getAttribute('aria-label')?.startsWith('End session of Portal Parent'),
        ).length === n,
      before - 1,
    )
  })

  useCase('SEC-03', 'Turn on two-step sign-in and sign in with a code', async ({ openTab }) => {
    const admin = administrator()
    const code = await totp()
    const { page, dialog, press, alert, closed } = await openTab()
    await press('Security')
    await page.getByRole('heading', { name: 'Security', exact: true }).waitFor()
    await press('Turn on')
    await dialog.getByLabel('Current password').fill('wrong password')
    await press('Continue')
    await alert('not correct')
    await dialog.getByLabel('Current password').fill(admin.password)
    await press('Continue')
    const key = (await dialog.getByLabel('Setup key').textContent()).replace(/\s/g, '')
    await dialog.getByLabel('Code from the app').fill(code(key, step()))
    const enabled = step()
    await dialog.getByRole('button', { name: 'Turn on', exact: true }).click()
    await dialog.getByRole('list', { name: 'Recovery codes' }).waitFor()
    assert.equal(await dialog.locator('.recovery-codes li').count(), 8)
    await press('I have saved them')
    await page.locator('.badge').filter({ hasText: 'On' }).waitFor()

    // Signing in now takes the password and then a fresh code from the app.
    const other = await openTab()
    await other.signIn(admin.login, admin.password)
    await other.page.getByText('Two-step sign-in is on for this account.').waitFor()
    while (step() === enabled) await new Promise((r) => setTimeout(r, 500))
    await other.page.getByLabel('Code').fill(code(key, step()))
    await other.press('Verify and sign in')
    await other.button('Open CRM').waitFor()

    await press('Turn off')
    await dialog.getByLabel('Current password').fill(admin.password)
    await dialog.getByRole('button', { name: 'Turn off', exact: true }).click()
    await closed()
    await page.locator('.badge').filter({ hasText: 'Off' }).waitFor()
  })

  useCase('SEC-04', 'Sign in as a parent with a code sent to a mobile', async ({ openTab }) => {
    const { page, press, signIn, alert, fits } = await openTab()
    await signIn('portalparent')
    await press('Security')
    await page.getByRole('heading', { name: 'Security', exact: true }).waitFor()
    await press('Add mobile')
    const form = page.getByRole('dialog')
    await form.getByLabel('Mobile number').fill('12345')
    await form.getByLabel('Current password').fill(password)
    await press('Save mobile')
    await alert('10-digit', form)
    await form.getByLabel('Mobile number').fill('+91 98123 45678')
    await press('Save mobile')
    await page.getByText('Reset codes go to ••••••5678').waitFor()
    await press('Switch schools')
    await press('Sign out')
    await press('Parent mobile')
    await page.getByLabel('Mobile number').fill('98123 45678')
    await press('Send code')
    // The demo shows the text message on the page instead of sending it.
    const message = await page.locator('.sign-sandbox').textContent()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('Mobile sign-in')
    await page.getByLabel('Code').fill(message.match(/\d{6}/)[0])
    await press('Sign in')
    await page.getByRole('button', { name: 'Open Portal', exact: true }).waitFor()
  })
}
