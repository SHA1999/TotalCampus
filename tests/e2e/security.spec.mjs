import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { origin, password } from './harness.mjs'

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

  useCase('SEC-04', 'Sign in as a parent with a one-time code', async ({ openTab }) => {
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
    await press(/switch schools$/)
    await press('Sign out')
    await press('One-time code')
    await page.getByLabel('Mobile number, email or Student ID').fill('98123 45678')
    await press('Send code')
    // The demo shows the text message on the page instead of sending it.
    const message = await page.locator('.sign-sandbox').textContent()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('Mobile sign-in')
    await page.getByLabel('Code').fill(message.match(/\d{6}/)[0])
    await press('Sign in')
    await page.getByRole('button', { name: 'Open Portal', exact: true }).waitFor()
  })

  useCase('SEC-05', 'Recover a forgotten password as a parent', async ({ openTab }) => {
    const { page, press, alert, fits } = await openTab({ width: 390, height: 844 })
    const who = page.getByLabel('Mobile number, email or Student ID')
    const ask = async () => {
      await page.goto(origin + '/family/maple?forgot')
      await page.getByRole('heading', { name: 'Forgot password' }).waitFor()
      await who.fill('98123 45678')
      await press('Send code')
      return (await page.locator('.family-sandbox').innerText()).match(/\d{6}/)[0]
    }
    const code = await ask()
    await page.getByLabel('Code', { exact: true }).fill(code === '000000' ? '111111' : '000000')
    await press('Change password')
    await alert(/not correct or has expired/, page)
    await page.getByLabel('Code', { exact: true }).fill(code)
    await fits('Forgot password')
    await press('Change password')
    await page.getByRole('heading', { name: 'Your password is changed' }).waitFor()
    const made = await page.locator('dd').nth(1).innerText()
    assert.match(made, /^([A-Z][a-z]+-){2}\d{4}-[A-Z][a-z]+$/)
    await fits('New password')
    // Lina prefers one of her own, which later use cases sign in with.
    const again = await ask()
    await page.getByLabel('Code', { exact: true }).fill(again)
    await page.getByLabel('Choose my own password').click()
    await page.getByLabel('New password').fill(password)
    await press('Change password')
    await page.getByText(/and the password you chose/).waitFor()
  })

  useCase('SEC-06', 'Choose how families sign in', async ({ openTab, call }) => {
    const { app, open, page, press, dialog, closed, alert } = await openTab()
    await app('CRM')
    await open('CRM settings')
    await press('Messaging')
    const change = async (labels) => {
      await page
        .locator('.entry')
        .filter({ hasText: 'Channels and SMS' })
        .getByRole('button', { name: 'Change' })
        .click()
      for (const label of labels) await dialog.getByLabel(label).click()
      await press('Save channels and SMS')
    }
    const password = 'With a password'
    const codes = 'With a one-time code by SMS or email'
    await change([password, codes])
    await alert(/at least one/i)
    await dialog.getByLabel(password).click()
    await press('Save channels and SMS')
    await closed()
    const ways = async () => (await call('public/family/maple')).data
    assert.deepEqual([(await ways()).password, (await ways()).code], [true, false])
    const refused = await call('login/mobile', null, { school: 'maple', who: '9812345678' })
    assert.equal(refused.status, 403)
    await change([codes])
    await closed()
    assert.equal((await ways()).code, true)
  })
}
