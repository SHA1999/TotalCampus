// The same people in a real browser: the sign-in page, single sign-on, denied pages and sign-out.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { addFamily, password, signInAdmin } from './api-checks.mjs'
import { appOrigin, chromiumPath, shell } from './stack.mjs'

const homes = { crm: '/crm', erp: '/erp', lms: '/lms', hrms: '/hrms' }

// The code an authenticator app would show for a base32 key.
function totp(secret, at = Date.now()) {
  const bits = [...secret.replaceAll(/[\s=]/g, '').toUpperCase()]
    .map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'))
    .join('')
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)))
  const hash = createHmac('sha1', key).update(counter).digest()
  const offset = hash.at(-1) & 15
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0')
}

export async function browserChecks(t, stack, users) {
  const browser = await chromium.launch({ executablePath: chromiumPath(chromium) })
  const errors = []
  const keycloak = new URL(stack.settings.issuer).origin
  const shots = process.env.TC_SCREENSHOTS
  if (shots) mkdirSync(shots, { recursive: true })
  const person = async (options = {}) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      ...options,
    })
    context.setDefaultTimeout(15000)
    // Every request must stay on this machine.
    await context.route('**/*', (route) => {
      const { hostname } = new URL(route.request().url())
      if (hostname === '127.0.0.1') return route.continue()
      errors.push(route.request().url())
      return route.abort()
    })
    const page = await context.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    return { context, page }
  }
  const shot = async (page, name) =>
    shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true })
  const enter = async (page, username, secret = password) => {
    await page.getByLabel('Username').fill(username)
    await page.getByRole('textbox', { name: 'Password' }).fill(secret)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  }
  const account = (page) => page.getByRole('button', { name: 'Your account' }).last()
  const signOut = async (page) => {
    await account(page).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
    await page.waitForURL(/\/signed-out$/)
  }
  const admin = 'staff-maple@maple'
  const adminPassword = stack.accounts[admin]

  try {
    await t.test('One sign-in opens the shell and every app, also on its own address', async () => {
      const { context, page } = await person()
      await page.goto(shell + '/erp/students')
      assert.ok(page.url().startsWith(keycloak), 'asked to sign in first')
      await shot(page, 'sign-in')
      await enter(page, admin, 'not-the-password')
      await page.getByText('That username or password is not correct.').waitFor()
      await enter(page, admin, adminPassword)
      await page.waitForURL(shell + '/erp/students')
      await account(page).waitFor()
      await page.goto(shell)
      await page.getByRole('button', { name: 'Open ERP' }).waitFor()
      await shot(page, 'apps')
      for (const [app, path] of Object.entries(homes)) {
        const direct = await page.goto(appOrigin(app) + path)
        assert.equal(page.url(), appOrigin(app) + path, app + ' opened without a second sign-in')
        assert.equal(direct.status(), 200, app)
        await account(page).waitFor()
        const proxied = await page.goto(shell + path)
        assert.equal(proxied.status(), 200, app)
        await account(page).waitFor()
      }
      const kept = await page.evaluate(() => ({
        cookie: document.cookie,
        local: JSON.stringify(localStorage),
        session: JSON.stringify(sessionStorage),
      }))
      assert.doesNotMatch(kept.cookie, /tc_session/)
      assert.doesNotMatch(kept.local + kept.session, /eyJ|tc-session"/, 'no token in the page')
      const other = await context.newPage()
      await other.goto(appOrigin('hrms') + '/hrms')
      await account(other).waitFor()
      await page.goto(shell)
      // Hold the answer, so the button has to show that signing out has started.
      const ending = Promise.withResolvers()
      const logout = '**/api/auth/oidc/logout'
      await page.route(logout, async (route) => {
        await ending.promise
        await route.fallback()
      })
      await account(page).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
      const progress = page.getByRole('button', { name: 'Signing out…' })
      await progress.waitFor()
      assert.ok(await progress.isDisabled(), 'signing out cannot be pressed twice')
      await page.keyboard.press('Escape')
      assert.ok(await progress.isVisible(), 'the progress stays until the page changes')
      await shot(page, 'signing-out')
      ending.resolve()
      await page.waitForURL(/\/signed-out$/)
      await page.unroute(logout)
      await shot(page, 'signed-out')
      const served = await (await context.request.get(shell + '/signed-out')).text()
      assert.match(served, /You are signed out/, 'the message needs no scripts')
      for (const url of [shell + '/', ...Object.keys(homes).map((a) => appOrigin(a) + homes[a])]) {
        await page.goto(url)
        assert.ok(page.url().startsWith(keycloak), url + ' needs a new sign-in')
      }
      // The tab that stayed open notices as soon as it asks for data.
      await other.getByRole('button', { name: 'Refresh data' }).click()
      await other.getByRole('dialog', { name: 'Your session has ended' }).waitFor()
      await shot(other, 'session-ended')
      await other.getByRole('link', { name: 'Sign in again' }).click()
      await enter(other, admin, adminPassword)
      await other.waitForURL(appOrigin('hrms') + '/hrms')
      await context.close()
    })

    await t.test('The sign-in pages show the logo of the school', async () => {
      const { context, page } = await person()
      const ours = page.locator('.campus-brand > span')
      const own = page.getByRole('img', { name: 'School logo' })
      await page.goto(shell + '/crm')
      await ours.waitFor()
      assert.equal(await own.isVisible(), false, 'two schools share this server')
      assert.doesNotMatch(await page.content(), /anita|for example/)
      await enter(page, admin, adminPassword)
      await page.waitForURL(shell + '/crm')
      // An outline of a school with its name, such as an administrator uploads.
      const saved = await page.evaluate(async () => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 600, height: 150 })
        const pen = canvas.getContext('2d')
        pen.fillStyle = '#8a1c2b'
        pen.fillRect(0, 15, 120, 120)
        pen.font = 'bold 64px serif'
        pen.fillText('Maple Grove', 145, 97)
        const body = await new Promise((done) => canvas.toBlob(done, 'image/png'))
        const headers = { 'Content-Type': 'application/octet-stream', 'X-Campus-Request': '1' }
        return (await fetch('/api/school/logo', { method: 'POST', headers, body })).status
      })
      assert.equal(saved, 201)
      await signOut(page)
      // A failed attempt names the school.
      await page.goto(shell + '/crm')
      await enter(page, admin, 'not-the-password')
      await own.waitFor()
      assert.equal(await ours.isVisible(), false)
      await shot(page, 'sign-in-logo')
      await page.emulateMedia({ colorScheme: 'dark' })
      await shot(page, 'sign-in-logo-dark')
      await page.emulateMedia({ colorScheme: 'light' })
      await page.goto(shell + '/family/maple?forgot')
      await own.waitFor()
      await shot(page, 'family-logo')
      await context.close()
    })

    await t.test('The phone app opens at /m, and its sign-in page knows the school', async () => {
      const { context, page } = await person({ viewport: { width: 390, height: 844 } })
      await page.goto(shell + '/m?view=profile')
      await page.waitForURL(keycloak + '/**')
      await enter(page, users.parent)
      await page.waitForURL(shell + '/m?view=profile')
      // This parent has no child yet, which is as far as the app goes.
      await page.getByRole('heading', { name: 'No student linked yet' }).waitFor()
      await shot(page, 'phone-app')
      await page.getByRole('button', { name: 'Sign out' }).click()
      await page.waitForURL(/\/signed-out$/)

      // What the installed app opens in the phone's browser.
      const query = new URLSearchParams({
        school: 'MAPLE',
        state: 's'.repeat(43),
        challenge: 'c'.repeat(43),
      })
      await page.goto(shell + '/api/auth/app/login?' + query)
      assert.equal(await page.getByLabel('Username').inputValue(), '')
      await shot(page, 'phone-sign-in')
      // This browser has no app to open. The API checks cover what happens after Keycloak agrees.
      const back = page.waitForRequest((r) => r.url().includes('/api/auth/app/callback'))
      await enter(page, users.parent.split('@')[0])
      assert.ok(new URL((await back).url()).searchParams.get('code'), 'Keycloak knew the school')
      await context.close()
    })

    await t.test('A family opens its details and signs in on our page', async () => {
      const phone = '9744411102'
      const { link } = await addFamily(await signInAdmin(stack), {
        student: 'Vihaan Example',
        guardian: 'Sana Example',
        phone,
        email: 'sana.example@example.test',
        login: 'mgs-2027-000778',
      })
      const { context, page } = await person({ viewport: { width: 390, height: 844 } })
      const press = (name) => page.getByRole('button', { name, exact: true }).click()
      const { pathname, search } = new URL(link)
      await page.goto(shell + pathname + search)
      await page.getByLabel('Last four digits of your mobile number').fill('1102')
      await shot(page, 'family-details-check')
      await press('Show my sign-in details')
      const mine = page.getByRole('region', { name: 'Sign-in for Sana Example' })
      const secret = await mine.locator('dd').nth(1).innerText()
      assert.match(await mine.locator('dd').first().innerText(), /^parent-\d{6}@maple$/)
      await page.getByRole('region', { name: 'Sign-in for Vihaan Example' }).waitFor()
      await shot(page, 'family-details')
      await page.reload()
      await page.getByRole('alert').filter({ hasText: 'no longer works' }).waitFor()

      // From the shared sign-in page, with the school this browser remembers.
      await page.goto(shell)
      await shot(page, 'family-start')
      await page.getByRole('link', { name: 'Sign in as a student or parent' }).click()
      await page.getByLabel('Mobile number, email or Student ID').fill(phone)
      await page.getByLabel('Password').fill('not-the-password')
      await press('Sign in')
      await page.getByRole('alert').filter({ hasText: 'does not match' }).waitFor()
      await page.getByLabel('Password').fill(secret)
      await shot(page, 'family-password')
      await press('Sign in')
      await page.waitForURL(shell + '/')
      await page.getByRole('button', { name: 'Open Portal', exact: true }).waitFor()
      await shot(page, 'family-home')
      await signOut(page)

      // A code works as well, and somebody who works at the school gets the other form.
      await page.goto(shell + '/family/maple')
      await page.getByRole('link', { name: 'I work at the school' }).click()
      await page.getByRole('textbox', { name: 'Password' }).waitFor()
      await page.goto(shell + '/family/maple')
      await press('One-time code')
      await page.getByLabel('Mobile number, email or Student ID').fill('sana.example@example.test')
      await press('Send code')
      const message = await page.getByText('Sandbox message').locator('..').innerText()
      await page.getByLabel('Code', { exact: true }).fill(message.match(/\d{6}/)[0])
      await shot(page, 'family-code')
      await press('Sign in')
      await page.waitForURL(shell + '/')
      await signOut(page)

      await page.goto(shell + '/family/maple?forgot')
      await page.getByLabel('Mobile number, email or Student ID').fill(phone)
      await press('Send code')
      const reset = await page.getByText('Sandbox message').locator('..').innerText()
      await page.getByLabel('Code', { exact: true }).fill(reset.match(/\d{6}/)[0])
      await shot(page, 'family-recover')
      await press('Change password')
      await page.getByRole('heading', { name: 'Your password is changed' }).waitFor()
      assert.notEqual(await page.locator('dd').nth(1).innerText(), secret)
      await shot(page, 'family-recovered')
      const wide = await page.evaluate(() => document.documentElement.scrollWidth)
      assert.ok(wide <= 390, 'fits a phone')
      await context.close()
    })

    await t.test('Roles decide which apps and pages open', async () => {
      const cases = [
        [users.teacher, ['ERP', 'LMS'], '/erp', '/hrms'],
        [users.accounts, ['ERP'], '/erp', '/crm'],
        [users.hr, ['HRMS'], '/hrms', '/erp'],
        [users.parent, ['LMS', 'Portal'], '/portal', '/access'],
      ]
      for (const [username, apps, yes, no] of cases) {
        const { context, page } = await person()
        await page.goto(shell)
        await enter(page, username)
        await page.waitForURL(shell + '/')
        const cards = page.getByRole('button', { name: /^Open (CRM|ERP|LMS|HRMS|Portal)$/ })
        await cards.first().waitFor()
        const names = await cards.evaluateAll((all) =>
          all.map((b) => (b.getAttribute('aria-label') ?? b.textContent).replace('Open ', '')),
        )
        assert.deepEqual(names.sort(), apps, username)
        assert.equal((await page.goto(shell + yes)).status(), 200, username + ' ' + yes)
        const app = Object.entries(homes).find(([, path]) => path === no)?.[0] ?? 'crm'
        for (const origin of [shell, appOrigin(app)]) {
          const denied = await page.goto(origin + no)
          assert.equal(denied.status(), 403, username + ' ' + origin + no)
          await page.getByRole('alert').filter({ hasText: 'have access to this page' }).waitFor()
        }
        if (username === users.parent) await shot(page, 'denied')
        await context.close()
      }
    })

    await t.test('A member changes their password and turns on two-step sign-in', async () => {
      const { context, page } = await person()
      await page.goto(shell + '/access/security')
      await enter(page, users.teacher)
      await page.getByRole('heading', { name: 'Security', exact: true }).waitFor()
      await page.getByRole('button', { name: 'Change password' }).click()
      const next = 'Another-passphrase-456'
      await page.waitForURL((url) => url.origin === keycloak)
      await page.locator('#password-new').fill(next)
      await page.locator('#password-confirm').fill(next)
      await page.getByRole('button', { name: /Submit|Save/ }).click()
      await page.getByText('Your sign-in settings were updated').waitFor()
      await page.getByRole('button', { name: 'Turn on', exact: true }).click()
      await page.waitForURL((url) => url.origin === keycloak)
      await page.getByRole('link', { name: 'Unable to scan?' }).click()
      const key = await page.locator('#kc-totp-secret-key').innerText()
      await page.locator('#totp').fill(totp(key))
      await page.locator('#userLabel').fill('Test phone')
      await page.getByRole('button', { name: /Submit|Save/ }).click()
      await page.getByText('Your sign-in settings were updated').waitFor()
      await page.getByRole('button', { name: 'Turn off', exact: true }).waitFor()
      await shot(page, 'security')
      await signOut(page)
      await page.getByRole('link', { name: 'Sign in' }).click()
      await enter(page, users.teacher, next)
      const code = page.locator('#otp')
      await code.waitFor()
      await shot(page, 'two-step')
      await code.fill('000000')
      await page.getByRole('button', { name: 'Sign in', exact: true }).click()
      await page.getByText('Invalid authenticator code.').waitFor()
      // Keycloak accepts each code once, so use the one for the next half minute.
      await code.fill(totp(key, Date.now() + 30000))
      await page.getByRole('button', { name: 'Sign in', exact: true }).click()
      await page.waitForURL(shell + '/')
      await context.close()
    })

    await t.test('An administrator resets that member from Team access', async () => {
      const { context, page } = await person()
      await page.goto(shell + '/access/security')
      await enter(page, admin, adminPassword)
      await page.getByRole('heading', { name: 'Security', exact: true }).waitFor()
      const result = await page.evaluate(async (next) => {
        const send = (path, body) =>
          fetch('/api/' + path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Campus-Request': '1' },
            body: JSON.stringify(body),
          }).then((r) => r.status)
        return [
          await send('auth/accounts/asha', { change: 'resetTwoStep' }),
          await send('crm', {
            action: 'staff',
            login: 'asha',
            name: 'Asha Teacher',
            role: 'Education User',
            additional: [],
            active: true,
            password: next,
          }),
        ]
      }, 'Temporary-passphrase-2')
      assert.deepEqual(result, [201, 201])
      const member = await person()
      await member.page.goto(shell)
      await enter(member.page, users.teacher, 'Temporary-passphrase-2')
      await member.page.locator('#password-new').fill(password + '4')
      await member.page.locator('#password-confirm').fill(password + '4')
      await member.page.getByRole('button', { name: /Submit|Save/ }).click()
      await member.page.waitForURL(shell + '/')
      await member.context.close()
      await page.goto(shell + '/access')
      await account(page).waitFor()
      await shot(page, 'team-access')
      await page.goto(shell + '/access/audit')
      await page.getByText('asha').first().waitFor()
      await shot(page, 'audit')
      await context.close()
    })

    await t.test('Sign-in works on a phone and with the keyboard alone', async () => {
      const { context, page } = await person({ viewport: { width: 360, height: 740 } })
      await page.goto(shell)
      await shot(page, 'sign-in-phone')
      const wide = () =>
        page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      assert.ok((await wide()) <= 0, 'no sideways scrolling on the sign-in page')
      await page.locator('#username').focus()
      await page.keyboard.type(users.hr)
      await page.keyboard.press('Tab')
      await page.keyboard.type(password)
      await page.keyboard.press('Enter')
      await page.waitForURL(shell + '/')
      await page.getByRole('button', { name: 'Open HRMS' }).waitFor()
      assert.ok((await wide()) <= 0, 'no sideways scrolling in the shell')
      await page.locator('.own-photo').click()
      await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
      await page.getByRole('heading', { name: 'You are signed out' }).waitFor()
      await context.close()
    })

    await t.test('Families can still open the application form without an account', async () => {
      const { context, page } = await person()
      const opened = await page.goto(shell + '/apply/maple')
      assert.ok(opened.status() < 400)
      assert.equal(page.url(), shell + '/apply/maple')
      await context.close()
    })
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
