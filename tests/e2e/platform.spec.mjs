import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { schools } from './data.mjs'
import { origin } from './harness.mjs'

export default function platform(useCase) {
  useCase('PLT-01', 'Open an app from My apps and move between apps', async ({ openTab }) => {
    const { page, button, press, app, switchApp } = await openTab()
    for (const name of ['CRM', 'ERP', 'LMS', 'HRMS']) await button('Open ' + name).waitFor()
    await app('ERP')
    assert.equal(new URL(page.url()).pathname.startsWith('/erp'), true)
    await switchApp('HRMS')
    await page.getByRole('heading', { name: 'To do', exact: true }).waitFor()
    await page.getByRole('button', { name: /^At work today/ }).waitFor()
    await switchApp('CRM')
    await press('Home')
    await button('Open LMS').press('Enter')
    await page.getByRole('heading', { name: 'LMS', exact: true }).waitFor()
  })

  useCase('PLT-02', 'Open a page by its address and use reload and back', async ({ openTab }) => {
    const { page, heading, open } = await openTab()
    await page.goto(origin + '/crm/tasks')
    await heading('Tasks')
    await page.reload()
    await heading('Tasks')
    await open('Leads')
    await page.goBack()
    await heading('Tasks')
  })

  useCase('PLT-03', 'Choose a dark or light theme that survives a reload', async ({ openTab }) => {
    const { page, button, press, app, open } = await openTab()
    await app('CRM')
    await open('Leads')
    await press('Dark theme')
    await page.reload()
    await page.getByRole('heading', { name: 'Leads', exact: true }).waitFor()
    assert.equal(await button('Dark theme').getAttribute('aria-pressed'), 'true')
    const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
    assert.equal(await scheme(), 'dark')
    await press('Light theme')
    assert.equal(await scheme(), 'light')
  })

  useCase('PLT-04', 'Use every app on a phone without sideways scrolling', async ({ openTab }) => {
    const { page, press, app, switchApp, open, fits } = await openTab({ width: 390, height: 844 })
    await app('CRM')
    for (const [product, sections] of [
      ['CRM', ['Leads', 'Follow-ups', 'Contacts', 'Tasks']],
      ['ERP', ['Students', 'Fee billing', 'Attendance', 'Timetable']],
      ['LMS', ['Library']],
      ['HRMS', ['Staff', 'Payroll']],
    ]) {
      if (product !== 'CRM') await switchApp(product)
      // The menu takes the keyboard, keeps it and gives it back.
      const at = () => page.evaluate(() => document.activeElement.ariaLabel)
      await press('Open navigation')
      assert.equal(await at(), 'Hide navigation')
      assert.ok(await page.evaluate(() => document.querySelector('main').inert))
      await page.keyboard.press('Escape')
      assert.equal(await at(), 'Open navigation')
      assert.ok(!(await page.evaluate(() => document.querySelector('main').inert)))
      for (const section of sections) {
        await press('Open navigation')
        await open(section)
        await page.locator('.workspace-loading').waitFor({ state: 'detached' })
        await page.waitForFunction((name) => document.title === name, section + ' · CampusWeave')
        await fits(product + ' ' + section)
      }
    }
  })

  useCase('PLT-05', 'Jump to search with Ctrl+K', async ({ openTab }) => {
    const { page, app, open } = await openTab()
    await app('CRM')
    await open('Leads')
    await page.getByText('Aarav Sharma').first().waitFor()
    await page.keyboard.press('Control+k')
    assert.ok(
      await page
        .getByLabel('Search', { exact: true })
        .evaluate((el) => el === document.activeElement),
    )
  })

  useCase('PLT-06', 'Switch schools and see only that school’s records', async ({ openTab }) => {
    const { page, app, open, school, press } = await openTab()
    await app('CRM')
    await open('Leads')
    await page.getByText(/Showing 1–8 of \d+/).waitFor()
    const maple = await page.getByText(/Showing 1–8 of \d+/).innerText()
    await school(schools.cedar)
    await app('CRM')
    await open('Leads')
    await page.getByText(/Showing 1–8 of \d+/).waitFor()
    assert.notEqual(await page.getByText(/Showing 1–8 of \d+/).innerText(), maple)
    await page.getByLabel('Search', { exact: true }).fill('Aarav Sharma')
    await page.getByText('No matching records').waitFor()
    await school(schools.maple)
    await press('Open CRM')
  })

  useCase('PLT-07', 'See what needs doing on the ERP home page', async ({ openTab }) => {
    const { page, app, heading, fits } = await openTab()
    await app('ERP')
    const todo = page.getByRole('region', { name: 'To do' })
    await todo.getByRole('button', { name: /students have no section/ }).waitFor()
    await todo.getByRole('button', { name: /Add the school’s address/ }).waitFor()
    await page.getByRole('button', { name: /Fees outstanding/ }).click()
    await heading('Fee billing')
    await page.goBack()
    await page.setViewportSize({ width: 390, height: 844 })
    await todo.getByRole('button', { name: /Create your first class section/ }).waitFor()
    await fits('ERP home')
    await todo.getByRole('button', { name: /Create your first class section/ }).click()
    await heading('Students')
  })

  useCase(
    'PLT-08',
    'Move between apps with the tabs and fold the sidebar to icons',
    async ({ openTab }) => {
      const { page, button, press, app, open, heading, fits } = await openTab()
      const tabs = page.getByRole('navigation', { name: 'Apps', exact: true })
      const marked = () => tabs.locator('[aria-current=page]').allTextContents()
      const width = () => page.locator('aside').evaluate((el) => el.getBoundingClientRect().width)
      const wide = (px) =>
        page.waitForFunction(
          (w) => document.querySelector('aside').getBoundingClientRect().width === w,
          px,
        )
      await button('Open CRM').waitFor()
      assert.deepEqual(await tabs.getByRole('button').allTextContents(), [
        'Home',
        'CRM',
        'Operations',
        'HR',
        'LMS',
      ])
      assert.deepEqual(await marked(), ['Home'])
      assert.equal(await button('Toggle sidebar').count(), 0)
      await app('CRM')
      // While the next app loads, the header and the sidebar stay, and only the middle waits.
      await page.route('**/api/workspace', async (route) => {
        await delay(400)
        await route.continue()
      })
      await page.addInitScript(() => {
        const look = () => {
          if (document.querySelector('.shell')) {
            const tab = document.querySelector('.app-tabs [aria-current=page]')?.textContent
            const pages = document.querySelectorAll('aside nav button').length
            const seen = JSON.parse(sessionStorage.getItem('tc-test-frames') ?? '[]')
            const now = [tab ?? 'no tab', pages].join(' ')
            if (seen.at(-1) !== now)
              sessionStorage.setItem('tc-test-frames', JSON.stringify([...seen, now]))
          }
          requestAnimationFrame(look)
        }
        requestAnimationFrame(look)
      })
      await press('Operations')
      await heading('ERP')
      const pages = await page.locator('aside nav button').count()
      assert.deepEqual(
        await page.evaluate(() => JSON.parse(sessionStorage.getItem('tc-test-frames'))),
        ['Operations ' + pages],
      )
      await page.unroute('**/api/workspace')
      assert.deepEqual(await marked(), ['Operations'])
      assert.equal(await width(), 208)
      await press('Toggle sidebar')
      await wide(66)
      await open('Students')
      await button('Fee billing').hover()
      await page.getByRole('tooltip').filter({ hasText: 'Fee billing' }).waitFor()
      await press('HR')
      await heading('HRMS')
      await wide(66)
      await press('Toggle sidebar')
      await wide(208)
      // The settings belong to the school, not to an app.
      await press('School settings')
      await heading('Team access')
      assert.deepEqual(await marked(), [])
      await press('LMS')
      await heading('LMS')
      for (const px of [1100, 768, 390, 320]) {
        await page.setViewportSize({ width: px, height: 844 })
        await fits('Header at ' + px)
        for (const tab of await tabs.getByRole('button').all()) assert.ok(await tab.isVisible())
        assert.equal(
          await tabs.evaluate((el) => el.scrollWidth <= el.clientWidth),
          true,
          'Tabs at ' + px,
        )
      }
    },
  )
}
