import { password } from './harness.mjs'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { createAgent, memoryStore } from '../../infra/fleet/agent/agent.mjs'
import { join as joinPortal, portal as portalOf } from '../../infra/fleet/agent/portal.mjs'
import { practice } from '../../infra/fleet/agent/practice.mjs'
import { signRelease } from '../../infra/fleet/agent/release.mjs'

const portal = 'CampusWeave (owner portal)'

// The company that runs CampusWeave looks after its schools here.
export default function owner(useCase) {
  useCase('OWN-01', 'See every school at a glance', async ({ openTab }) => {
    const { page, school, heading, open, row, see, fits } = await openTab()
    await school(portal)
    await heading('Overview')
    await page.getByRole('heading', { name: /students in 2 schools/ }).waitFor()
    // Growth is told in a sentence and a picture with numbers, never a list of empty months.
    await page.getByRole('heading', { name: /new students? this month/ }).waitFor()
    await page.getByRole('heading', { name: /signed in today/ }).waitFor()
    assert.equal(await page.getByText('Show as a table').count(), 0)
    await page
      .getByRole('button', { name: /Maple Grove School/ })
      .first()
      .click()
    await heading('Maple Grove School')
    await see('Staff accounts')
    await see('Practice only')
    await open('Schools')
    await row('Cedar Heights School').waitFor()
    await row('Cedar Heights School')
      .getByText(/^of \d+ (person|people)$/)
      .waitFor()
    // Totals only: no name of a student or a parent reaches this page.
    assert.equal(await page.getByText('Aarav Sharma').count(), 0)
    await page.setViewportSize({ width: 390, height: 844 })
    for (const path of [
      ...['', '/schools', '/deployments', '/plans', '/invoices', '/team', '/activity', '/settings'],
    ]) {
      await page.goto(new URL('/platform' + path, page.url()).href)
      await page.getByRole('heading', { level: 1 }).waitFor()
      await page.waitForFunction(() => !document.querySelector('.workspace-loading'))
      await fits('Owner portal ' + path)
    }
  })

  useCase('OWN-02', 'Add a school and bill it', async ({ openTab, call }) => {
    const { page, school, open, press, dialog, choose, closed, heading, see, row, printed } =
      await openTab()
    await school(portal)
    await open('Schools')
    await press('Add school')
    await dialog.getByLabel('School name').fill('Lakeside Public School')
    assert.equal(await dialog.getByLabel('Permanent ID').inputValue(), 'lakeside')
    await dialog.getByLabel('First administrator').fill('Ravi Menon')
    await choose(dialog, 'Plan after the trial', 'Growth')
    await dialog.getByRole('button', { name: 'Add school' }).click()
    await dialog.getByText('The password is not shown again.').waitFor()
    const first = await dialog.locator('code').innerText()
    await dialog.getByRole('button', { name: 'Open the school’s account' }).click()
    await heading('Lakeside Public School')
    // The first administrator can sign in with what the screen showed.
    const signed = await call('login', null, {
      school: 'lakeside',
      login: 'staff-lakeside',
      password: first,
    })
    assert.equal(signed.status, 201)

    await press('End trial and make active')
    await dialog.getByRole('button', { name: 'Make active' }).click()
    await closed()
    await see('Active')
    await press('Issue invoice')
    // Growth is ₹2,500 a month for a school with no students yet, and 18% GST.
    await see('₹2,950', dialog)
    await dialog.getByRole('button', { name: 'Issue invoice' }).click()
    await closed()
    await open('Invoices')
    await row('Lakeside Public School').getByText('Unpaid').waitFor()
    await row('Lakeside Public School')
      .getByText(/^in \d+ days$/)
      .waitFor()
    await see('Still to come')
    await printed(
      () => page.getByRole('button', { name: /^Print CW-/ }).click(),
      'Lakeside Public School',
    )
    await press('Record payment')
    await dialog.getByLabel('Reference').fill('UTR 5521')
    await dialog.getByRole('button', { name: 'Record payment' }).click()
    await closed()
    await row('Lakeside Public School').getByText('Paid', { exact: true }).waitFor()
  })

  useCase('OWN-03', 'Pause a school and open it again', async ({ openTab }) => {
    const { page, school, press, dialog, closed, heading, see } = await openTab()
    const cedar = await openTab()
    await cedar.school('Cedar Heights School')
    await cedar.app('CRM')
    await school(portal)
    await page.goto(new URL('/platform/schools?school=cedar', page.url()).href)
    await heading('Cedar Heights School')
    await press('Pause school')
    await dialog.getByLabel('Reason, for your team').fill('Two invoices unpaid')
    await dialog.getByRole('button', { name: 'Pause school' }).click()
    await closed()
    await see('Paused')
    await cedar.page.reload()
    await cedar.page.getByText(/account is paused/).waitFor()
    await press('Open the school again')
    await dialog.getByRole('button', { name: 'Open school' }).click()
    await closed()
    await cedar.page.reload()
    await cedar.page.getByRole('heading', { name: /^Good / }).waitFor()
  })

  useCase('OWN-04', 'Give a colleague a role in the owner portal', async ({ openTab }) => {
    const { page, school, open, press, dialog, choose, closed, row, button } = await openTab()
    await school(portal)
    await open('Team')
    await press('Add person')
    await dialog.getByLabel('Name', { exact: true }).fill('Arun Das')
    await dialog.getByLabel('Username').fill('arun')
    await dialog.getByLabel('First password').fill(password)
    await choose(dialog, 'Role', 'Viewer')
    await dialog.getByRole('button', { name: 'Add person' }).click()
    await closed()
    await row('Arun Das').getByText('Viewer').waitFor()
    // The last owner cannot step down, or nobody could run the portal.
    await row('Neha Kapoor').getByRole('button', { name: 'Edit' }).click()
    await choose(dialog, 'Role', 'Manager')
    await dialog.getByRole('button', { name: 'Save person' }).click()
    await dialog.getByRole('alert').waitFor()
    await page.keyboard.press('Escape')
    await closed()

    await press('Switch schools')
    await page.getByText('Sign in with a username').click()
    await choose(dialog, 'School', portal)
    await page.getByLabel('Username').fill('arun')
    await page.getByLabel('Password').fill(password)
    await press('Sign in')
    await open('Schools')
    await row('Maple Grove School').waitFor()
    assert.equal(await button('Add school').count(), 0)
    await open('Activity')
    await page
      .getByText(/Neha Kapoor/)
      .first()
      .waitFor()
  })

  useCase('OWN-05', 'Update a school’s server and go back', async ({ openTab }) => {
    const { page, school, open, press, dialog, choose, closed, row, see, button, phone } =
      await openTab()
    // Releases are signed away from the portal, which only knows the public key.
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const releaseKey = publicKey.export({ format: 'pem', type: 'spki' })
    writeFileSync(join(process.env.TC_HOME, 'release.pub'), releaseKey)
    const release = (version) =>
      signRelease(
        {
          version,
          commit: 'a'.repeat(40),
          image: 'registry.example/campus@sha256:' + 'b'.repeat(64),
          migration: 110,
          oldest: 108,
          built: new Date().toISOString(),
          notes: 'Made for this test.',
        },
        privateKey.export({ format: 'pem', type: 'pkcs8' }),
      )
    await school(portal)
    await open('Deployments')
    await press('Releases')
    for (const version of ['1.0.0', '1.1.0']) {
      await page.locator('input[type=file]').setInputFiles({
        name: `campusweave-${version}.json`,
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(release(version))),
      })
      await row(version).waitFor()
    }

    await press('Add server')
    await dialog.getByLabel('Name', { exact: true }).fill('Cedar server')
    await dialog.getByLabel('Cedar Heights School').click()
    await dialog.getByRole('button', { name: 'Add server' }).click()
    const command = await dialog.locator('.fleet-command').innerText()
    const [, origin, code] = /--portal (\S+) --code (\S+)/.exec(command)
    await press('Done')
    await closed()
    // A real agent joins with the code from the screen, through the address in the command.
    // Only the installing is pretended.
    const agent = createAgent({
      driver: practice(),
      store: memoryStore(),
      outcome: memoryStore(null),
      owner: portalOf(await joinPortal(origin + '/api', code)),
      releaseKey,
    })
    let working = true
    const loop = (async () => {
      while (working) {
        await agent.turn()
        await wait(300)
      }
    })()
    try {
      await press('Servers')
      await row('Cedar server').getByText('Online').waitFor()
      const runs = (version) =>
        row('Cedar server')
          .locator('[data-label=Release]')
          .filter({ hasText: new RegExp('^' + version) })
          .waitFor({ timeout: 30000 })
      const update = async (version) => {
        await press('Update servers')
        await choose(dialog, 'Release', version)
        await dialog.getByLabel(/^Watch each group/).fill('0')
        await dialog.getByRole('button', { name: 'Ask for approval' }).click()
        await closed()
        await page.getByRole('heading', { name: 'Update to ' + version }).waitFor()
        await press('Approve and start')
        await runs(version)
      }
      await update('1.0.0')
      await update('1.1.0')
      await phone('Deployments')

      await press('Roll back Cedar server')
      await dialog.getByLabel('Reason').fill('Reports print twice')
      await dialog.getByRole('button', { name: 'Roll back', exact: true }).click()
      await closed()
      await runs('1.0.0')
      await press('History')
      await see('Cedar server back to 1.0.0')
      // The school's own page says where it runs.
      await page.goto(new URL('/platform/schools?school=cedar', page.url()).href)
      await page.getByText('Cedar server').first().waitFor()
      assert.equal(await button('Update servers').count(), 0)
    } finally {
      working = false
      await loop
    }
  })
}
