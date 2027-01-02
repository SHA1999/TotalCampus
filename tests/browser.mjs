import { zones } from '../packages/workspace/zones.mjs'
import { crmJourney } from './crm-browser.mjs'
import { financeJourney } from './finance-browser.mjs'
import { schoolDayJourney } from './school-day-browser.mjs'
import { examJourney } from './exam-browser.mjs'
import { staffJourney } from './staff-browser.mjs'
import { supplyJourney } from './supply-browser.mjs'
import { serviceJourney } from './service-browser.mjs'
import { portalJourney } from './portal-browser.mjs'
import { learningJourney } from './learning-browser.mjs'
import { securityJourney } from './security-browser.mjs'
import { admissionJourney } from './admission-browser.mjs'
import { chromium } from 'playwright'
import { seedStudent } from './seed-student.mjs'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import { createServer } from 'node:net'

mkdirSync('.local', { recursive: true })
const temp = mkdtempSync(resolve('.local/ui-'))
process.env.TC_HOME = temp
// The built-in sign-in needs no Docker. tests/keycloak covers Keycloak in a browser.
process.env.TC_AUTH = 'local'
// A fixed port can already be taken on a busy machine, so ask the system for a free one.
const sock = createServer().listen(0, '127.0.0.1')
await once(sock, 'listening')
process.env.TC_DB_PORT = String(sock.address().port)
await new Promise((done) => sock.close(done))
process.env.TC_REQUESTS_PER_SESSION = '1000000'
process.env.TC_MAP_STYLE = 'plain'
process.env.TC_ROUTE_SERVER = 'none'
// On Windows the database server can hold a captured pipe open after pg_ctl exits.
const db = (cmd) =>
  execFileSync(process.execPath, ['tools/database.mjs', cmd], { stdio: 'inherit' })
// The CRM home greets the person in place of its own name.
const homes = { CRM: /^Good (morning|afternoon|evening)/ }
const errors = []
const origin = 'http://127.0.0.1:3190'
// Lists come from the server. Wait until the rows match the search and filters on screen.
const settled = (tab) =>
  tab.waitForFunction(() => !document.querySelector('section[aria-busy=true]'))
async function checkBrand(tab, title = 'CampusWeave · School workspace') {
  // The address of an app forwards to its first page, whose title comes with it.
  await tab.waitForFunction((text) => document.title === text, title)
  const brand = tab.locator('header .brand')
  assert.equal(await brand.textContent(), 'CampusWeave')
  // The logo is drawn in the page, and the browser tab's icon is a file with the same drawing.
  const mark = brand.locator('svg')
  assert.ok(await mark.isVisible())
  const shapes = await mark.locator('path').evaluateAll((list) => list.map((p) => p.outerHTML))
  const icon = await tab.evaluate(async () => {
    const file = await fetch(document.querySelector('link[rel="icon"]').href)
    const box = document.createElement('div')
    box.innerHTML = await file.text()
    return [...box.querySelectorAll('path')].map((p) => p.outerHTML)
  })
  assert.deepEqual(shapes, icon)
}

const productServers = []
let api, web, worker, browser, page, seed
try {
  db('start')
  db('seed')
  const { start } = await import('../apps/api/dist/index.js')
  const isolated = process.env.TC_ISOLATED_UI === '1'
  api = await start(isolated ? 0 : undefined)
  const apiOrigin = await api.server.getUrl()
  // Lets the journeys make a lead a student without walking through its admission case.
  const database = await import('../packages/database/dist/index.js')
  // Takes a lead id, or a student's name for leads the journey made through a page.
  seed = async (lead) => {
    const { scoped, sql } = database
    const id = /^[0-9a-f-]{36}$/.test(lead)
      ? lead
      : (
          await scoped(api.db, { school: 'maple', user: 'automation' }, (tx) =>
            tx.execute(sql`SELECT id FROM campus.enquiries WHERE student=${lead}`),
          )
        ).rows[0].id
    await seedStudent({ db: api.db, scoped, sql }, id)
  }
  worker = spawn(process.execPath, ['apps/worker/dist/index.js'], { stdio: 'inherit' })
  web = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3190'],
    { cwd: 'apps/web', stdio: 'inherit' },
  )
  for (let i = 0; i < 100; i++) {
    if (web.exitCode !== null) throw Error('Server stopped')
    if (
      await fetch(isolated ? origin : origin + '/api/health').then(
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
  page.setDefaultTimeout(isolated ? 15000 : 5500)
  page.on('pageerror', (e) => errors.push(e.message))
  const sidebars = new Map()
  const testPort = (port) => (isolated ? port + 200 : port)
  const localRequests = (origin) => async (route) => {
    const url = route.request().url()
    if (isolated && url.startsWith(origin + '/api/')) {
      const response = await route
        .fetch({
          url: apiOrigin + url.slice((origin + '/api').length),
          maxRedirects: 0,
        })
        .catch((err) => {
          // A tab may close while a request it no longer needs is still running.
          if (!/Request context disposed|has been closed/.test(err.message)) throw err
        })
      if (!response) return
      return route.fulfill({ response })
    }
    if (isolated && url.startsWith(origin + '/')) {
      const target = new URL(url)
      const zone = Object.entries(zones).find(
        ([name, { port, paths }]) =>
          target.port === String(port) ||
          [...paths, name + '-static'].includes(target.pathname.split('/')[1]),
      )
      if (zone) {
        target.port = String(testPort(zone[1].port))
        return route.continue({ url: target.href })
      }
    }
    if (url.startsWith(origin + '/')) return route.continue()
    errors.push(url)
    return route.abort()
  }
  await page.route('**/*', localRequests(origin))
  {
    const products = ['crm', 'erp', 'lms', 'hrms', 'portal', 'platform']
    for (const [index, product] of products.entries()) {
      const port = zones[product].port
      const address = 'http://127.0.0.1:' + port
      const server = spawn(
        process.execPath,
        [
          'node_modules/next/dist/bin/next',
          'start',
          '-H',
          '127.0.0.1',
          '-p',
          String(testPort(port)),
        ],
        { cwd: 'apps/' + product, stdio: 'inherit' },
      )
      productServers.push(server)
      const tab = await browser.newPage()
      try {
        tab.on('pageerror', (e) => errors.push(e.message))
        await tab.route('**/*', localRequests(address))
        for (let i = 0; i < 120; i++) {
          if (server.exitCode !== null) throw Error(product + ' server stopped')
          if (
            await fetch('http://127.0.0.1:' + testPort(port) + '/' + product).then(
              (res) => res.ok,
              () => false,
            )
          )
            break
          await delay(200)
        }
        await tab.goto(address)
        const name = product === 'portal' ? 'Portal' : product.toUpperCase()
        await checkBrand(
          tab,
          product === 'platform' ? 'CampusWeave · Owner portal' : name + ' · CampusWeave',
        )
        // An administrator has no family record and is not on the team that runs CampusWeave.
        if (product === 'portal' || product === 'platform') {
          await tab.getByText(/don’t have access/).waitFor()
          console.log(product + ' standalone passed')
          continue
        }
        await tab
          .getByRole('heading', { name: homes[product.toUpperCase()] ?? product.toUpperCase() })
          .first()
          .waitFor()
        assert.equal(new URL(tab.url()).pathname, '/' + product)
        for (const other of products.filter((x) => x !== product)) {
          assert.equal(
            await tab.getByRole('button', { name: other.toUpperCase(), exact: true }).count(),
            0,
          )
        }
        sidebars.set(product, await tab.locator('aside nav button').allTextContents())
        const section = ['Inbox', 'Students', 'Library'][index]
        if (section) {
          // The CRM and ERP homes show work to do in place of a list of pages.
          const name = (product === 'lms' ? 'Open ' : '') + section
          await tab.getByRole('button', { name, exact: true }).click()
          await tab.getByRole('heading', { name: section, exact: true }).waitFor()
        } else await tab.getByRole('heading', { name: 'To do', exact: true }).waitFor()
        console.log(product + ' standalone passed')
      } finally {
        await tab.close()
      }
    }
  }
  const button = (name) => page.getByRole('button', { name, exact: true })
  const switchProduct = async (app) => {
    await button('Home').click()
    await button('Open ' + app).click()
    await page.getByRole('heading', { name: homes[app] ?? app, exact: true }).waitFor()
  }
  const choose = async (scope, name, option) => {
    await scope.getByRole('combobox', { name, exact: true }).click()
    const menu = page.getByRole('listbox')
    if (option) await menu.getByRole('option', { name: option, exact: true }).click()
    else await menu.getByRole('option').first().click()
    await menu.waitFor({ state: 'hidden' })
    await settled(page)
  }
  const dialog = page.getByRole('dialog')
  const snap = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: '.local/' + name + '.png', fullPage: true })
  }
  // The server sends the whole message, also for a reason, and ignores one it does not know.
  for (const [query, title] of [
    ['', 'You are signed out'],
    ['?reason=no-access', 'No school access'],
    ['?reason=constructor', 'You are signed out'],
  ]) {
    await page.goto(origin + '/signed-out' + query)
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
    await page.getByRole('link', { name: 'Sign in', exact: true }).waitFor()
  }
  await page.goto(origin + '/signed-out')
  await snap('signed-out')
  await page.goto(origin)
  await button('Open CRM').waitFor()
  await checkBrand(page)
  await snap('shell')
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Dark theme').click()
  await snap('shell-mobile')
  // Opening an app must answer the click at once, even while that app's server is slow.
  const slowApp = (url) => url.origin === origin && url.pathname === '/hrms'
  const appGate = Promise.withResolvers()
  await page.route(slowApp, async (route) => {
    await appGate.promise
    await route.fallback()
  })
  // Playwright cannot read a page that is being left, so the page writes down what it showed.
  await page.evaluate(() => {
    new MutationObserver(() => {
      const status = document.querySelector('main [role=status]')?.textContent
      const card = document.querySelector('[aria-label="Open CRM"]')
      if (status)
        sessionStorage.setItem(
          'tc-test-leaving',
          status + (card?.checkVisibility() ? ' with cards' : ''),
        )
    }).observe(document.body, { childList: true, subtree: true })
  })
  const held = page.waitForRequest((r) => slowApp(new URL(r.url())))
  try {
    await button('Open HRMS').click({ noWaitAfter: true })
    await held
    await delay(500)
  } finally {
    appGate.resolve()
  }
  await page.getByRole('heading', { name: 'To do', exact: true }).waitFor()
  await page.unroute(slowApp)
  assert.equal(await page.evaluate(() => sessionStorage.getItem('tc-test-leaving')), 'Loading HR…')
  assert.deepEqual(await page.locator('aside nav button').allTextContents(), sidebars.get('hrms'))
  await button('Light theme').click()
  await page.setViewportSize({ width: 1440, height: 1000 })
  // Menu pages load ahead of the click, so hold this one before CRM opens.
  const reports = new URL('/crm/reports', origin)
  const slowRoute = (url) => url.origin === reports.origin && url.pathname === reports.pathname
  const gate = Promise.withResolvers()
  const early = Promise.withResolvers()
  await page.route(slowRoute, async (route) => {
    early.resolve()
    await gate.promise
    await route.fallback()
  })
  for (const app of ['ERP', 'LMS', 'CRM']) {
    await button('Home').click()
    await button('Open ' + app).press('Enter')
    await page.getByRole('heading', { name: homes[app] ?? app, exact: true }).waitFor()
    assert.deepEqual(
      await page.locator('aside nav button').allTextContents(),
      sidebars.get(app.toLowerCase()),
    )
  }
  await button('Leads').click()
  await page.getByText('Aarav Sharma').waitFor()
  // Nobody has opened Reports yet. Its response stays held until a second destination is chosen.
  await early.promise
  try {
    await button('Reports').press('Enter')
    await page.getByRole('status').filter({ hasText: 'Loading Reports…' }).waitFor()
    assert.equal(await button('Reports').getAttribute('aria-busy'), 'true')
    assert.ok(await button('Reports').isDisabled())
    await snap('navigation-loading')
    await button('Contacts').click()
  } finally {
    gate.resolve()
    await page.unroute(slowRoute)
  }
  await page.getByRole('heading', { name: 'Contacts', exact: true }).waitFor()
  assert.equal(await page.locator('aside nav [aria-busy=true]').count(), 0)
  await button('Leads').click()
  await page.getByText('Aarav Sharma').waitFor()
  await page.keyboard.press('Control+k')
  assert.ok(
    await page
      .getByLabel('Search', { exact: true })
      .evaluate((el) => el === document.activeElement),
  )
  await page.keyboard.press('Tab')
  await snap('admissions')
  await button('Refresh data').hover()
  await page.getByRole('tooltip').waitFor()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Dark theme').press('Enter')
  await page.reload()
  await page.getByText('Aarav Sharma').waitFor()
  assert.equal(await button('Dark theme').getAttribute('aria-pressed'), 'true')
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
    'dark',
  )
  await snap('mobile-dark')
  await page.getByRole('combobox', { name: 'Filter stage' }).press('Enter')
  await page.getByRole('listbox').waitFor()
  await page.screenshot({ path: '.local/select-dark.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await page.getByRole('listbox').waitFor({ state: 'hidden' })
  // The form starts in its first field, and closing it goes back to the button.
  await button('New lead').click()
  await dialog.getByLabel('Guardian email').waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  const focused = () => page.evaluate(() => document.activeElement.textContent.trim())
  assert.equal(await focused(), 'New lead')
  await button('New lead').click()
  await button('Choose follow-up date').click()
  const calendar = page.getByRole('dialog', { name: 'Follow-up date calendar' })
  await calendar.getByRole('grid').waitFor()
  await page.screenshot({ path: '.local/calendar-dark.png' })
  await page.keyboard.press('Escape')
  await calendar.waitFor({ state: 'hidden' })
  await button('Cancel').click()
  await button('Light theme').click()
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
    'light',
  )
  await snap('mobile')
  await page.getByRole('combobox', { name: 'Filter class' }).click()
  await page.getByRole('listbox').waitFor()
  await page.screenshot({ path: '.local/select-light.png', animations: 'disabled' })
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await button('Board view').click()
  await page.locator('.lane').first().waitFor()
  await snap('board')
  await button('List view').click()
  await button('Next page').click()
  await page.getByText('Showing 9–16 of 26').waitFor()
  await button('Previous page').click()
  await choose(page, 'Filter stage', 'Admitted')
  assert.equal(await page.locator('tbody tr').count(), 4)
  await choose(page, 'Filter stage', 'All stages')
  await button('New lead').click()
  await dialog.getByLabel('Student name').fill('Test Learner')
  await dialog.getByLabel('Guardian email').fill('sample@example.org')
  await dialog.getByLabel('Previous school').fill('Example School')
  await dialog.getByLabel('Guardian name').fill('Sample Guardian')
  await choose(dialog, 'Class', 'Class 5')
  await choose(dialog, 'Source', 'Website')
  await snap('lead-capture')
  const followUp = dialog.getByLabel('Follow-up date', { exact: true })
  await followUp.fill('31/02/2030')
  await button('Add lead').click()
  await dialog.getByRole('alert').waitFor()
  await followUp.fill('2030-05-06')
  await button('Choose follow-up date').click()
  await calendar.getByRole('grid').waitFor()
  await page.screenshot({ path: '.local/calendar-light.png' })
  await calendar.locator('[data-day="2030-05-07"] button').click()
  assert.equal(await followUp.inputValue(), '07/05/2030')
  await button('Add lead').click()
  await page.getByText('Test Learner').waitFor()
  await page.locator('nav button').filter({ hasText: 'Follow-ups' }).click()
  await page.getByRole('heading', { name: 'Follow-ups', exact: true }).waitFor()
  await page.getByLabel('Search', { exact: true }).fill('Test Learner')
  await page.getByText('Test Learner').click()
  await page.getByRole('heading', { name: 'Test Learner' }).waitFor()
  assert.equal(await dialog.count(), 0)
  await button('WhatsApp').click()
  assert.ok(await button('Send demo').isDisabled())
  await button('Note').click()
  await page.getByLabel('Message', { exact: true }).fill('Profile note')
  await button('Save note').click()
  await page.getByText('Profile note', { exact: true }).waitFor()
  await button('Edit lead').click()
  assert.equal(await page.getByLabel('Previous school').inputValue(), 'Example School')
  assert.equal(await dialog.getByLabel('Guardian email').inputValue(), 'sample@example.org')
  await dialog.getByLabel('Guardian email').fill('updated@example.org')
  await dialog.getByLabel('Phone number').fill('+91 90000 00001')
  await choose(dialog, 'Stage', 'Contacted')
  await button('Save changes').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByText('updated@example.org', { exact: true }).waitFor()
  await button('← Back to Follow-ups').click()
  await page.getByRole('heading', { name: 'Follow-ups', exact: true }).waitFor()
  await button('Leads').click()
  await page.locator('tr').filter({ hasText: 'Test Learner' }).getByText('Contacted').waitFor()
  await page.getByText('Test Learner').click()
  // Edit lead no longer admits; the admission case does (tests/e2e/onboarding.spec.mjs).
  await button('Win').waitFor()
  await snap('admit')
  await seed(new URL(page.url()).searchParams.get('lead'))
  await page.reload()
  await button('← Back to Leads').click()
  await page.getByText('Test Learner').locator('xpath=ancestor::tr').getByText('Admitted').waitFor()
  await switchProduct('ERP')
  await page.getByText('Create your first class section').waitFor()
  await button('Students').click()
  await page.getByText('Class 5 Foundations').first().waitFor()
  // These buttons are off while the page refreshes, and a key press does not wait for that.
  const enter = async (control) => {
    await control.click({ trial: true })
    await control.press('Enter')
  }
  const openStudent = (name) => enter(button('Open student record for ' + name))
  await openStudent('Test Learner')
  await dialog.getByText('updated@example.org', { exact: true }).waitFor()
  await button('Edit student details').click()
  await dialog.getByLabel('Student name').fill('Test Learner Rao')
  await dialog.getByLabel('Date of birth', { exact: true }).fill('04/02/2015')
  await button('Save student details').click()
  await dialog.getByText('Test Learner Rao', { exact: true }).waitFor()
  await button('Verify guardian').click()
  await button('Revoke verification').waitFor()
  await snap('erp-student-record')
  await button('Add guardian').click()
  await dialog.getByLabel('Guardian name').fill('Demo Aunt')
  await dialog.getByLabel('Mobile number').fill('9000000002')
  await dialog.getByLabel('Relationship').fill('Aunt')
  await button('Add guardian').click()
  const aunt = dialog.getByRole('article').filter({ hasText: 'Demo Aunt' })
  await aunt.waitFor()
  await button('Done').click()
  await page.reload()
  await page.getByLabel('Search', { exact: true }).fill('Learner Rao')
  await openStudent('Test Learner Rao')
  await aunt.waitFor()
  await button('Revoke verification').waitFor()
  await button('Edit student details').click()
  assert.equal(await dialog.getByLabel('Date of birth', { exact: true }).inputValue(), '04/02/2015')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.getByLabel('Search', { exact: true }).fill('')
  await openStudent('Anaya Gupta')
  await button('Link existing guardian').click()
  await dialog.getByLabel('Find by guardian').fill('Aunt')
  await choose(dialog, 'Guardian', 'Demo Aunt · 9000000002 · Test Learner Rao')
  await dialog.getByLabel('Relationship').fill('Mother')
  await button('Link guardian').click()
  await aunt.getByText('Linked to 2 students').waitFor()
  await aunt.getByRole('button', { name: 'Verify guardian' }).click()
  await aunt.getByRole('button', { name: 'Revoke verification' }).click()
  await aunt.getByRole('button', { name: 'Restore guardian' }).waitFor()
  await button('Done').click()
  await enter(button('Create section'))
  await dialog.getByLabel('Academic year').fill('2026')
  await choose(dialog, 'Class', 'Class 5')
  await dialog.getByLabel('Capacity').fill('2')
  await dialog.getByLabel('Section name').fill('A?')
  await dialog.getByRole('button', { name: 'Create section' }).click()
  await dialog.getByRole('alert').waitFor()
  await dialog.getByLabel('Section name').fill('A')
  await dialog.getByRole('button', { name: 'Create section' }).click()
  await dialog.waitFor({ state: 'hidden' })
  const pupil = page.locator('tr').filter({ hasText: 'Test Learner' })
  await enter(pupil.getByRole('button', { name: 'Assign placement' }))
  await choose(dialog, 'Section')
  // The suggested number arrives after the section is chosen. Typing at that same moment mixes the two.
  await page.waitForFunction(() => document.querySelector('[name=roll]')?.value)
  await dialog.getByLabel('Roll number').fill('7')
  await button('Save placement').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.reload()
  await pupil.getByRole('button', { name: 'Edit placement' }).click()
  assert.equal(await dialog.getByLabel('Roll number').inputValue(), '7')
  await dialog.getByLabel('Roll number').fill('8')
  await button('Save placement').click()
  await dialog.waitFor({ state: 'hidden' })
  await pupil.getByText('Placed', { exact: true }).waitFor()
  await snap('erp-students')
  await choose(page, 'Filter section', 'Pending placement')
  assert.equal(await pupil.count(), 0)
  await page.getByRole('button', { name: /View students in Class 5 · A/ }).click()
  await pupil.waitFor()
  assert.equal(await page.locator('tbody tr').count(), 1)
  await financeJourney({ page, button, snap, dialog, choose, switchProduct })
  await schoolDayJourney({ page, button, snap, dialog, choose })
  await examJourney({ page, button, snap, dialog, choose })
  await staffJourney({ page, button, snap, dialog, choose, switchProduct })
  await supplyJourney({ page, button, snap, dialog, choose })
  await serviceJourney({ page, button, snap, dialog, choose })
  const openTab = async () => {
    const tab = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
    tab.setDefaultTimeout(isolated ? 15000 : 5500)
    tab.on('pageerror', (e) => errors.push(e.message))
    await tab.route('**/*', localRequests(origin))
    await tab.goto(origin)
    return tab
  }
  await portalJourney({ page, button, dialog, choose, switchProduct, openTab })
  const { totp } = await import('../packages/domain/dist/index.js')
  await securityJourney({ page, button, dialog, choose, snap, openTab, totp })
  await switchProduct('LMS')
  await button('Library').click()
  await page.getByText('The library is empty.', { exact: false }).waitFor()
  // The address of the sample page that the library replaced.
  await page.goto(origin + '/lms/learning')
  await page.waitForURL(origin + '/lms/library')
  await page.getByRole('heading', { name: 'Library', exact: true }).waitFor()
  await button(/switch schools$/).click()
  await dialog.getByText('Cedar Heights School').click()
  await button('Open CRM').click()
  await button('Leads').click()
  await page.getByText('Showing 1–8 of 14').waitFor()
  await page.getByLabel('Search', { exact: true }).fill('Test Learner')
  await page.getByText('No matching records').waitFor()
  await page.reload()
  await page.getByText('Showing 1–8 of 14').waitFor()
  await button(/switch schools$/).click()
  await dialog.getByText('Maple Grove School').click()
  await button('Open CRM').click()
  await button('Leads').click()
  await page.getByText('Showing 1–8 of 27').waitFor()
  await page.goto(origin + '/crm/tasks')
  const tasks = page.getByRole('heading', { name: 'Tasks', exact: true })
  await tasks.waitFor()
  await page.reload()
  await tasks.waitFor()
  await button('Leads').click()
  await page.waitForURL(origin + '/admissions')
  await page.goBack()
  await tasks.waitFor()
  await crmJourney(page, button, snap, dialog, choose, seed)
  await button('Open CRM').click()
  await button('Leads').click()
  for (const width of [1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
      'overflow ' + width,
    )
    if (width === 390) {
      await switchProduct('ERP')
      await button('Open navigation').click()
      await button('Students').click()
      await page.getByRole('heading', { name: 'Students' }).waitFor()
      await page.getByText('Class 5 Foundations').first().waitFor()
      await page.getByLabel('Search', { exact: true }).fill('Test Learner')
      await openStudent('Test Learner Rao')
      await aunt.getByText('Pending', { exact: true }).waitFor()
      await snap('erp-student-mobile')
      assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
      await button('Done').click()
      await button('Edit placement').click()
      assert.equal(await dialog.getByLabel('Roll number').inputValue(), '8')
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      )
      await snap('erp-mobile')
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      await button('Open navigation').click()
      await button('Fee billing').click()
      await page.getByText('₹2,500', { exact: true }).first().waitFor()
      await switchProduct('LMS')
      await button('Open navigation').click()
      await button('Library').click()
      await page.getByRole('heading', { name: 'Library', exact: true }).waitFor()
      await switchProduct('CRM')
      await button('Open navigation').click()
      await button('Leads').click()
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  for (const theme of ['Dark', 'Light']) {
    await button(theme + ' theme').click()
    await switchProduct('CRM')
    for (const section of [
      'Leads',
      'Follow-ups',
      'Inbox',
      'Support',
      'Contacts',
      'Deals',
      'Tasks',
      'Calls',
      'Reports',
      'CRM settings',
      'Students',
      'Attendance',
      'Timetable',
      'Exams',
      'Transport',
      'Hostel',
      'Notices',
      'Notifications',
      'Family messages',
      'Certificates',
      'Fee billing',
      'Accounting',
      'Purchasing',
      'Stock',
      'Assets',
      'My classes',
      'Classwork',
      'Courses',
      'Library',
      'Staff',
      'Staff attendance',
      'Staff leave',
      'Payroll',
      'My HR',
    ]) {
      if (section === 'Students') await switchProduct('ERP')
      if (section === 'My classes') await switchProduct('LMS')
      if (section === 'Staff') await switchProduct('HRMS')
      await page.locator('aside nav button').filter({ hasText: section }).first().click()
      await page.getByRole('heading', { name: section, exact: true }).waitFor()
      assert.equal(
        await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
        theme.toLowerCase(),
      )
      assert.equal(
        await page
          .locator(
            'select:visible:not([aria-hidden="true"]),input[type=date]:visible,input[type=checkbox]:visible:not([aria-hidden="true"])',
          )
          .count(),
        0,
        section,
      )
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        section + ' overflow',
      )
    }
  }
  // These add students, so they run after the checks that count them.
  await admissionJourney({ page, button, snap, dialog, choose, switchProduct, openTab, seed })
  await learningJourney({ api: apiOrigin, openTab })
  await button('Home').click()
  await button('Team access').click()
  await button('New member').click()
  await dialog.getByLabel('Full name').fill('Test Employee')
  await dialog.getByLabel('Username').fill('testemployee')
  await dialog.getByLabel('Password').fill('samplepassphrase123')
  await dialog.getByRole('checkbox', { name: 'CRM User', exact: true }).click()
  await button('Save team member').click()
  await dialog.getByText('Choose at least one app role.').waitFor()
  await dialog.getByRole('checkbox', { name: 'Employee', exact: true }).click()
  await button('Save team member').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByText('Test Employee', { exact: true }).waitFor()
  await button(/switch schools$/).click()
  await dialog.getByText('Sign in with a username').click()
  await dialog.getByLabel('Username').fill('testemployee')
  await dialog.getByLabel('Password').fill('samplepassphrase123')
  await button('Sign in').click()
  await button('Open HRMS').waitFor()
  assert.equal(await page.locator('.app-card').count(), 1)
  assert.equal(await button('CRM').count(), 0)
  await button('Open HRMS').click()
  await button('Open My HR').waitFor()
  assert.equal(await button('Open Staff').count(), 0)
  await page.goBack()
  await button('Open HRMS').waitFor()
  await page.goBack()
  await page.getByText(/don’t have access/).waitFor()
  await page.reload()
  await page.getByText(/don’t have access/).waitFor()
  await button(/switch schools$/).click()
  await button('Sign out').click()
  await page.reload()
  await button('Sign in').waitFor()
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
  for (const proc of [worker, web, ...productServers])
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
