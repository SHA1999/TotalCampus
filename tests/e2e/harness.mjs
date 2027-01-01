// Starts the database, API, worker, shell and the five product servers once for the use-case suite,
// and gives each use case a fresh browser tab that only talks to loopback.
import { zones } from '../../packages/workspace/zones.mjs'
import { chromium } from 'playwright'
import { caller } from '../../tools/learning-demo.mjs'
import { seedStudent } from '../seed-student.mjs'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import { createServer } from 'node:net'

export const origin = 'http://127.0.0.1:3190'
export const password = 'samplepassphrase123'
const products = ['crm', 'erp', 'lms', 'hrms', 'portal', 'platform']
const timeout = Number(process.env.TC_E2E_TIMEOUT || 8000)

async function freePort() {
  const sock = createServer().listen(0, '127.0.0.1')
  await once(sock, 'listening')
  const { port } = sock.address()
  await new Promise((done) => sock.close(done))
  return port
}

export async function startCampus() {
  mkdirSync('.local', { recursive: true })
  const temp = mkdtempSync(resolve('.local/e2e-'))
  process.env.TC_HOME = temp
  process.env.TC_AUTH = 'local'
  // A fixed port can already be taken on a busy machine, so ask the system for a free one.
  process.env.TC_DB_PORT = process.env.TC_DB_PORT || String(await freePort())
  process.env.TC_REQUESTS_PER_SESSION = '1000000'
  process.env.TC_MAP_STYLE = 'plain'
  process.env.TC_ROUTE_SERVER = 'none'
  const db = (cmd) =>
    execFileSync(process.execPath, ['tools/database.mjs', cmd], { stdio: 'inherit' })
  const processes = []
  const errors = []
  const quiet = { stdio: ['ignore', 'ignore', 'inherit'] }
  let api, browser
  const stop = async () => {
    await browser?.close()
    for (const proc of processes)
      if (proc.exitCode === null) {
        const exited = once(proc, 'exit')
        proc.kill('SIGTERM')
        await exited
      }
    if (api) {
      await api.server.close()
      await api.db.$client.end()
    }
    try {
      db('stop')
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  }
  try {
    db('start')
    db('seed')
    const { start } = await import('../../apps/api/dist/index.js')
    api = await start()
    const apiOrigin = await api.server.getUrl()
    processes.push(spawn(process.execPath, ['apps/worker/dist/index.js'], quiet))
    const next = (cwd, port) =>
      spawn(
        process.execPath,
        ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)],
        { cwd, ...quiet },
      )
    const web = next('apps/web', 3190)
    processes.push(web)
    const ready = async (proc, url) => {
      for (let i = 0; i < 150; i++) {
        if (proc.exitCode !== null) throw Error('Server stopped: ' + url)
        if (
          await fetch(url).then(
            (r) => r.ok,
            () => false,
          )
        )
          return
        await delay(200)
      }
      throw Error('Server did not start: ' + url)
    }
    const servers = products.map((name) => {
      const proc = next('apps/' + name, zones[name].port)
      processes.push(proc)
      return ready(proc, 'http://127.0.0.1:' + zones[name].port + '/' + name)
    })
    await Promise.all([ready(web, origin + '/api/health'), ...servers])
    browser = await chromium.launch({
      executablePath:
        process.env.CHROMIUM_PATH ||
        (!existsSync(chromium.executablePath()) && existsSync('/usr/bin/chromium')
          ? '/usr/bin/chromium'
          : undefined),
    })
    // Every request must stay on this machine.
    const loopback = (address) => async (route) => {
      const url = route.request().url()
      if (url.startsWith(address + '/')) return route.continue()
      // A file the page itself holds, and the browser's own PDF reader that shows it.
      if (url.startsWith('blob:' + address + '/') || /^chrome(-extension)?:/.test(url))
        return route.continue()
      errors.push(url)
      return route.abort()
    }
    const tabs = []
    const openTab = async ({ address = origin, width = 1440, height = 1000, ...options } = {}) => {
      const context = await browser.newContext({ viewport: { width, height }, ...options })
      const page = await context.newPage()
      page.setDefaultTimeout(timeout)
      page.on('pageerror', (e) => errors.push(e.message))
      await page.route('**/*', loopback(address))
      tabs.push(context)
      await page.goto(address)
      return ui(page)
    }
    const closeTabs = async () => {
      for (const context of tabs.splice(0)) {
        await context.unrouteAll({ behavior: 'ignoreErrors' })
        await context.close()
      }
    }
    // Calls the API directly, as the learning demo script does.
    const call = caller(apiOrigin)
    // Makes a lead a student without the admission case, for use cases that only need one.
    const { scoped, sql } = await import('../../packages/database/dist/index.js')
    // Takes a lead id, or the student's name for a family the use cases added through a page.
    const seed = async (lead, school = 'maple') => {
      const id = /^[0-9a-f-]{36}$/.test(lead)
        ? lead
        : (
            await scoped(api.db, { school, user: 'automation' }, (tx) =>
              tx.execute(sql`SELECT id FROM campus.enquiries WHERE student=${lead}`),
            )
          ).rows[0].id
      await seedStudent({ db: api.db, scoped, sql }, id, school)
    }
    return { openTab, closeTabs, call, seed, errors, stop }
  } catch (e) {
    await stop()
    throw e
  }
}

// Shared helpers that read like the steps in docs/use-cases.md.
export function ui(page) {
  const dialog = page.getByRole('dialog')
  const confirm = page.getByRole('alertdialog')
  const button = (name) => page.getByRole('button', { name, exact: true })
  const row = (text) => page.locator('tr').filter({ hasText: text })
  const see = (text, scope = page) => scope.getByText(text, { exact: true }).first().waitFor()
  const heading = (name) => page.getByRole('heading', { name, exact: true }).waitFor()
  const closed = () => dialog.waitFor({ state: 'hidden' })
  const alert = (text, scope = dialog) =>
    scope.getByRole('alert').filter({ hasText: text }).first().waitFor()
  // Lists come from the server. Wait until the rows match the search and filters on screen.
  const settled = () =>
    page.waitForFunction(() => !document.querySelector('section[aria-busy=true]'))
  const press = async (name) => {
    await settled()
    await button(name).click()
  }
  const choose = async (scope, name, option) => {
    await scope.getByRole('combobox', { name, exact: true }).click()
    const menu = page.getByRole('listbox')
    if (option) await menu.getByRole('option', { name: option, exact: true }).click()
    else await menu.getByRole('option').first().click()
    await menu.waitFor({ state: 'hidden' })
    await settled()
  }
  // Chooses a file in the open photo dialog and saves it.
  const savePhoto = async (file) => {
    await dialog.getByLabel('Photo file').last().setInputFiles(file)
    await press('Save photo')
    await button('Save photo').waitFor({ state: 'detached' })
  }
  const app = async (name) => {
    await button('Open ' + name).click()
    // The CRM home greets the person by name.
    if (name === 'CRM')
      await page
        .getByRole('heading', { level: 1 })
        .filter({ hasText: /^(CRM$|Good )/ })
        .waitFor()
    else await heading(name)
  }
  const switchApp = async (name) => {
    await press('Home')
    await app(name)
  }
  // Sidebar buttons can carry a count after the name, such as "Follow-ups 3".
  // The first page of every app is called Overview there, and its heading is the app's own.
  const open = async (section, title = section) => {
    const name = new RegExp('^' + section.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s*\\d.*)?$')
    await page.locator('aside nav button').filter({ hasText: name }).first().click()
    await heading(title)
  }
  const school = async (name) => {
    await press(/switch schools$/)
    await dialog.getByText(name).click()
    await closed()
  }
  const signIn = async (login, secret = password) => {
    await press(/switch schools$/)
    await page.getByText('Sign in with a username').click()
    await page.getByLabel('Username').fill(login)
    await page.getByLabel('Password').fill(secret)
    await press('Sign in')
  }
  const fits = async (label) =>
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      label + ' scrolls sideways',
    )
  const phone = async (label, check) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('.workspace-loading').waitFor({ state: 'detached' })
    await fits(label)
    if (check) await check()
    await page.setViewportSize({ width: 1440, height: 1000 })
  }
  // Replaces window.print so a receipt, payslip or report card can be read.
  const printed = async (trigger, text) => {
    await page.evaluate(() => {
      window.print = () => {
        window.printedText = document.querySelector('.receipt-sheet').innerText
      }
    })
    await trigger()
    await page.waitForFunction((t) => window.printedText?.includes(t), text)
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    await page.locator('.receipt-sheet').waitFor({ state: 'detached' })
  }
  return {
    page,
    dialog,
    confirm,
    button,
    press,
    row,
    see,
    heading,
    closed,
    alert,
    choose,
    settled,
    savePhoto,
    app,
    switchApp,
    open,
    school,
    signIn,
    fits,
    phone,
    printed,
  }
}
