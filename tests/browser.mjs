import { crmJourney } from './crm-browser.mjs'
import { chromium } from 'playwright'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'

mkdirSync('.local', { recursive: true })
const temp = mkdtempSync(resolve('.local/ui-'))
process.env.TC_HOME = temp
process.env.TC_DB_PORT = '55435'
const db = (cmd) => execFileSync(process.execPath, ['tools/database.mjs', cmd], { stdio: 'pipe' })
const errors = []
const origin = 'http://127.0.0.1:3190'
let api, web, worker, browser, page
try {
  db('start')
  db('seed')
  const { start } = await import('../apps/api/dist/index.js')
  api = await start()
  worker = spawn(process.execPath, ['apps/worker/dist/index.js'], { stdio: 'inherit' })
  web = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3190'],
    { cwd: 'apps/web', stdio: 'inherit' },
  )
  for (let i = 0; i < 100; i++) {
    if (web.exitCode !== null) throw Error('Server stopped')
    if (
      await fetch(origin + '/api/health').then(
        (r) => r.ok,
        () => false,
      )
    )
      break
    await delay(150)
  }
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH ||
      (!existsSync(chromium.executablePath()) && existsSync('/usr/bin/chromium')
        ? '/usr/bin/chromium'
        : undefined),
  })
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(5500)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith(origin + '/')) return route.continue()
    errors.push(url)
    return route.abort()
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const snap = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: '.local/' + name + '.png', fullPage: true })
  }
  await page.goto(origin)
  await page.getByText('Aarav Sharma').waitFor()
  await page.keyboard.press('Control+k')
  assert.ok(
    await page
      .getByLabel('Search', { exact: true })
      .evaluate((el) => el === document.activeElement),
  )
  await page.keyboard.press('Tab')
  await snap('admissions')
  await page.setViewportSize({ width: 390, height: 844 })
  await snap('mobile')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await button('Board view').click()
  await page.locator('.lane').first().waitFor()
  await snap('board')
  await button('List view').click()
  await button('Next page').click()
  await page.getByText('Showing 9–16 of 26').waitFor()
  await button('Previous page').click()
  await page.getByLabel('Filter stage').selectOption('Admitted')
  assert.equal(await page.locator('tbody tr').count(), 4)
  await page.getByLabel('Filter stage').selectOption('All stages')
  await button('New enquiry').click()
  await dialog.getByLabel('Student name').fill('Test Learner')
  await dialog.getByLabel('Guardian name').fill('Sample Guardian')
  await dialog.getByLabel('Class').selectOption('5')
  await dialog.getByLabel('Phone number').fill('9000000001')
  await dialog.getByLabel('Follow-up date').fill('2030-05-07')
  await button('Add enquiry').click()
  await page.getByText('Test Learner').waitFor()
  await page.locator('nav button').filter({ hasText: 'Follow-ups' }).click()
  await page.getByRole('heading', { name: 'Follow-ups', exact: true }).waitFor()
  await page.getByLabel('Search', { exact: true }).fill('Test Learner')
  await page.getByText('Test Learner').click()
  await dialog.getByLabel('Stage').selectOption('Contacted')
  await button('Save changes').click()
  await dialog.waitFor({ state: 'hidden' })
  await button('Admissions').click()
  await page.locator('tr').filter({ hasText: 'Test Learner' }).getByText('Contacted').waitFor()
  await page.getByText('Test Learner').click()
  await dialog.getByLabel('Stage').selectOption('Admitted')
  await snap('admit')
  await button('Confirm admission').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByText('Test Learner').locator('xpath=ancestor::tr').getByText('Admitted').waitFor()
  await button('Students').click()
  await page.getByText('Class 5 Foundations').first().waitFor()
  await button('Fees').click()
  await page
    .locator('tr')
    .filter({ hasText: 'Test Learner' })
    .getByRole('button', { name: 'Record payment' })
    .click()
  await button('Confirm payment').click()
  await page.locator('tr').filter({ hasText: 'Test Learner' }).getByText('Paid').waitFor()
  await button('Learning').click()
  await page
    .locator('tr')
    .filter({ hasText: 'Test Learner' })
    .getByText('Class 5 Foundations')
    .waitFor()
  const learner = page.locator('tr').filter({ hasText: 'Test Learner' })
  await learner.getByRole('button', { name: 'Open lesson' }).click()
  await dialog.getByLabel('Your answer').fill('8')
  await button('Check answer').click()
  await dialog.getByRole('alert').waitFor()
  await dialog.getByLabel('Your answer').fill('7')
  await button('Check answer').click()
  await dialog.getByText('Lesson completed').waitFor()
  await snap('lesson')
  await button('Done').click()
  await learner.getByText('Completed').waitFor()
  await button('Switch schools').click()
  await dialog.getByText('Cedar Heights School').click()
  await page.getByText('Showing 1–8 of 14').waitFor()
  await page.getByLabel('Search', { exact: true }).fill('Test Learner')
  await page.getByText('No matching records').waitFor()
  await page.reload()
  await page.getByText('Showing 1–8 of 14').waitFor()
  await button('Switch schools').click()
  await dialog.getByText('Maple Grove School').click()
  await page.getByText('Showing 1–8 of 27').waitFor()
  await page.goto(origin + '/crm/tasks')
  const tasks = page.getByRole('heading', { name: 'Tasks', exact: true })
  await tasks.waitFor()
  await page.reload()
  await tasks.waitFor()
  await button('Admissions').click()
  await page.waitForURL(origin + '/')
  await page.goBack()
  await tasks.waitFor()
  await crmJourney(page, button, snap, dialog)
  for (const width of [1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
      'overflow ' + width,
    )
    if (width === 390) {
      await button('Open navigation').click()
      await button('Students').click()
      await page.getByRole('heading', { name: 'Students' }).waitFor()
      await page.getByText('Class 5 Foundations').first().waitFor()
      await button('Open navigation').click()
      await button('Fees').click()
      await page.getByText('₹2,500', { exact: true }).first().waitFor()
      await button('Open navigation').click()
      await button('Learning').click()
      await page.getByText('Class 5 Foundations').first().waitFor()
      await button('Open navigation').click()
      await button('Admissions').click()
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'Passed browser flow, including school switch, persistence and five viewport widths. All browser requests stayed on loopback.',
  )
} catch (e) {
  if (page) await page.screenshot({ path: '.local/browser-failure.png' })
  console.error(errors)
  throw e
} finally {
  await browser?.close()
  for (const proc of [worker, web])
    if (proc && proc.exitCode === null) {
      const exited = once(proc, 'exit')
      proc.kill('SIGTERM')
      await exited
    }
  if (api) {
    await api.server.close()
    await api.db.$client.end()
  }
  db('stop')
  rmSync(temp, { recursive: true, force: true })
}
