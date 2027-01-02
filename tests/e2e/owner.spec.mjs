import { password } from './harness.mjs'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { s3Store } from '../s3-store.mjs'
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
    const { page, school, heading, open, row, see, fits, press, button } = await openTab()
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
    // Security belongs to the main shell, so it has no sidebar or tabs here, only a way back.
    for (const [width, way] of [
      [390, 'Your sign-in and security'],
      [1440, 'Security'],
    ]) {
      await page.setViewportSize({ width, height: 844 })
      await press(way)
      await heading('Security')
      await fits('Security at ' + width)
      for (const name of ['Toggle sidebar', 'Open navigation'])
        assert.equal(await button(name).count(), 0)
      await press('Back to owner portal')
      await heading('Overview')
      assert.equal(new URL(page.url()).pathname, '/platform')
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
    await choose(dialog, 'Plan', 'Growth')
    // A trial is a choice. Without one there are no days to fill in.
    assert.equal(await dialog.getByLabel('Days of free trial').count(), 0)
    await dialog.getByRole('checkbox', { name: /^Give a free trial first/ }).click()
    assert.equal(await dialog.getByLabel('Days of free trial').inputValue(), '30')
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

    await press(/switch schools$/)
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

  useCase('OWN-08', 'Add a school without a trial', async ({ openTab, call }) => {
    const { page, school, open, press, dialog, choose, closed, heading, see, phone } =
      await openTab()
    await school(portal)
    await open('Schools')
    await press('Add school')
    await dialog.getByLabel('School name').fill('Riverbank School')
    await dialog.getByLabel('First administrator').fill('Anil Thomas')
    await choose(dialog, 'Plan', 'Growth')
    await phone('Adding a school')
    await dialog.getByRole('button', { name: 'Add school' }).click()
    await closed()
    // No password to pass on and no trial. The next step is the server.
    await heading('Riverbank School')
    await see('Active')
    assert.equal(await page.getByText('Trial ends').count(), 0)
    await see(/This school has no server yet/)
    await phone('A school without a server')
    assert.equal((await call('public/schools/RIVERBANK')).status, 404)
    await press('Issue invoice')
    await see(/Any price per student is left out/, dialog)
    await page.keyboard.press('Escape')
    await closed()
    await press('Set up its server')
    await dialog.getByRole('heading', { name: 'Set up a server' }).waitFor()
    // The release is missing in this demo until the next use case, and the form says so.
    await see('Add a release first, under Releases. A new server installs it right away.', dialog)
    await page.keyboard.press('Escape')
    await closed()
    await heading('Deployments')
    await page.waitForURL((url) => !url.search)
  })

  // Releases are signed away from the portal, which only knows the public key.
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const releaseKey = publicKey.export({ format: 'pem', type: 'spki' })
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
  // A real agent joins with the command from the screen. Only the installing is pretended.
  const joinWith = async (command) => {
    const [, origin] = /(\S+)\/api\/fleet\/install\.sh/.exec(command)
    const [, code] = /--code (\S+)/.exec(command)
    const agent = createAgent({
      driver: practice({ pace: 20 }),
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
    return () => {
      working = false
      return loop
    }
  }

  const updates = ({ page, press, dialog, choose, closed, row }, name) => {
    const runs = (version) =>
      row(name)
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
    return { runs, update }
  }

  useCase('OWN-05', 'Set up a school’s own server', async ({ openTab, call }) => {
    const { page, school, open, press, dialog, choose, closed, row, see, phone } = await openTab()
    writeFileSync(join(process.env.TC_HOME, 'release.pub'), releaseKey)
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

    // A school without a trial comes here from its own page, with its name filled in.
    await page.goto(new URL('/platform/schools?school=riverbank', page.url()).href)
    await press('Set up its server')
    await dialog.getByRole('combobox', { name: 'School' }).getByText('Riverbank School').waitFor()
    assert.equal(await dialog.getByLabel('First administrator').inputValue(), 'Anil Thomas')
    await page.keyboard.press('Escape')
    await closed()

    await press('Set up a server')
    await choose(dialog, 'School', 'Cedar Heights School')
    await dialog.getByLabel('First administrator').fill('Sana Khan')
    assert.equal(await dialog.getByLabel('Server name').inputValue(), 'Cedar Heights School server')
    await dialog.getByLabel('Web address').fill('https://cedar.example.com')
    // This school wants the ERP and the family portal only.
    assert.ok(await dialog.getByLabel('Operations (ERP)').isDisabled())
    for (const app of ['CRM', 'HR', 'LMS'])
      await dialog.getByRole('checkbox', { name: new RegExp('^' + app + '\\b') }).click()
    await choose(dialog, 'Release', '1.0.0')
    // Where backups go has to be chosen. This school decides later.
    assert.ok(await dialog.getByRole('button', { name: 'Set up server' }).isDisabled())
    await choose(dialog, 'Database backups', 'None away from the server')
    // The portal says why it cannot reach a server.
    await dialog.getByLabel('Server address').fill('127.0.0.1')
    await dialog.getByLabel('Password', { exact: true }).fill('server password')
    await dialog.getByRole('button', { name: 'Set up server' }).click()
    await closed()
    await page
      .getByRole('heading', { name: 'Cedar Heights School server is not set up yet' })
      .waitFor()
    await see('This address belongs to the portal itself or to its provider.')
    await phone('A server that could not be set up')

    await press('Try again')
    await choose(dialog, 'Who installs it', 'I run a command on the server')
    await dialog.getByRole('button', { name: 'Make a new command' }).click()
    const command = await dialog.locator('.fleet-command').innerText()
    assert.match(command, /--site https:\/\/cedar\.example\.com /)
    await press('Done')
    await closed()
    const stop = await joinWith(command)
    try {
      await page
        .getByRole('heading', { name: 'Cedar Heights School server is ready' })
        .waitFor({ timeout: 30000 })
      await press('Servers')
      await row('Cedar Heights School server').getByText('Operations, Family portal').waitFor()
      await press('Show first password')
      await dialog.getByText('staff-cedar').waitFor()
      await dialog.locator('code').getByText('made-up-for-practice').waitFor()
      await press('Done')
      await closed()
      // The school's code now leads the phone app to its own server.
      const { data } = await call('public/schools/CEDAR')
      assert.equal(data.server, 'https://cedar.example.com')
    } finally {
      await stop()
    }
  })

  useCase('OWN-06', 'Update a school’s server and go back', async ({ openTab }) => {
    const tab = await openTab()
    const { page, school, open, press, dialog, closed, row, see, button, phone } = tab
    const name = 'Cedar Heights School server'
    await school(portal)
    await open('Deployments')
    // The server lost its agent. A new code lets it join again.
    await row(name).getByRole('button', { name: 'Edit' }).click()
    await press('Make a new code')
    await dialog.getByRole('button', { name: 'Make a new code' }).click()
    const command = await dialog.locator('.fleet-command').innerText()
    await press('Done')
    await closed()
    await row(name).getByText('Not joined').waitFor()
    const stop = await joinWith(command)
    try {
      await row(name).getByText('Online').waitFor()
      const { runs, update } = updates(tab, name)
      await update('1.0.0')
      await update('1.1.0')
      await phone('Deployments')

      await press('Roll back ' + name)
      await dialog.getByRole('combobox', { name: 'Go back to' }).getByText('1.0.0').waitFor()
      await dialog.getByLabel('Reason').fill('Reports print twice')
      await dialog.getByRole('button', { name: 'Roll back', exact: true }).click()
      await closed()
      await runs('1.0.0')
      await press('History')
      await see(name + ' back to 1.0.0')
      // The school's own page says where it runs.
      await page.goto(new URL('/platform/schools?school=cedar', page.url()).href)
      await page.getByText(name).first().waitFor()
      assert.equal(await button('Update servers').count(), 0)
    } finally {
      await stop()
    }
  })

  useCase('OWN-07', 'Keep backups of a school in a chosen store', async ({ openTab }) => {
    const tab = await openTab()
    const { page, school, open, press, dialog, choose, closed, row, see, alert, phone } = tab
    const name = 'Cedar Heights School server'
    const shop = await s3Store()
    let stop
    try {
      await school(portal)
      await open('Deployments')
      await row(name).getByText('No backups').waitFor()
      await row(name).getByRole('button', { name: 'Edit' }).click()
      await press('Make a new code')
      await dialog.getByRole('button', { name: 'Make a new code' }).click()
      stop = await joinWith(await dialog.locator('.fleet-command').innerText())
      await press('Done')
      await closed()
      await row(name).getByText('Online').waitFor()
      await updates(tab, name).update('1.1.0')

      await press('Backups of ' + name)
      await dialog.getByText('The data stays in India.').waitFor()
      await choose(dialog, 'Provider for the backups', 'Cloudflare R2')
      await dialog.getByText('Cloudflare does not promise that the data stays in India.').waitFor()
      await choose(dialog, 'Provider for the backups', 'Another S3 store, such as MinIO')
      await dialog.getByLabel('Store address for the backups').fill(shop.endpoint)
      await dialog.getByLabel('Bucket for the backups').fill('cedar-backups')
      await dialog.getByLabel('Access key for the backups').fill('BADKEY')
      await dialog.getByLabel('Secret key for the backups').fill('a-made-up-secret')
      await press('Save backups')
      await alert('The store for the backups did not accept a trial file.')
      await dialog.getByLabel('Access key for the backups').fill('GOODKEY')
      await press('Save backups')
      await closed()
      await see('Backups saved. The server starts with a full copy')
      await row(name).getByText('Backed up').waitFor({ timeout: 30000 })
      await phone('Servers with backups')

      // Without the recovery file nobody could read the copies if the portal is lost too.
      await press('Backups of ' + name)
      await dialog.getByText('Last restore test').waitFor()
      const saved = page.waitForEvent('download')
      await press('Download recovery file')
      const file = JSON.parse(readFileSync(await (await saved).path(), 'utf8'))
      assert.match(file.encryptionKey, /^[0-9a-f]{64}$/)
      assert.equal(file.bucket, 'cedar-backups')
      await phone('Backups of a server')
    } finally {
      await stop?.()
      shop.close()
    }
  })
}
