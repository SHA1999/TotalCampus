import { portrait } from './data.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { origin, password } from './harness.mjs'

export default function accessUseCases(useCase) {
  useCase('ACC-01', 'Add a team member with app roles', async ({ openTab }) => {
    const { page, dialog, press, closed } = await openTab()
    await press('Team access')
    await press('New member')
    await dialog.getByLabel('Full name').fill('Test Employee')
    // Each problem names its field and says what to change.
    await dialog.getByLabel('Username').fill('test@maple')
    await dialog.getByLabel('Password').fill('tooshort')
    await press('Save team member')
    await dialog.getByText(/^Username must be 2 to 40 characters.*It cannot contain @/).waitFor()
    await dialog.getByLabel('Username').fill('staff-maple')
    await press('Save team member')
    await dialog.getByText('Password needs at least 12 characters.').waitFor()
    await dialog.getByLabel('Password').fill(password)
    await press('Save team member')
    await dialog.getByText(/^Username staff-maple is already used by /).waitFor()
    await dialog.getByLabel('Username').fill('testemployee')
    // Turn off the default CRM role to show that one role is required.
    await dialog.getByRole('checkbox', { name: 'CRM User', exact: true }).click()
    await press('Save team member')
    await dialog.getByText('Choose at least one app role.').waitFor()
    await dialog.getByRole('checkbox', { name: 'Employee', exact: true }).click()
    await press('Save team member')
    await closed()
    await page.getByText('Test Employee', { exact: true }).waitFor()
  })

  useCase('ACC-02', 'Sign in with a username and see only permitted apps', async ({ openTab }) => {
    const { page, button, press, signIn } = await openTab()
    await signIn('testemployee')
    await button('Open HRMS').waitFor()
    assert.equal(await page.locator('.app-card').count(), 1)
    assert.equal(await button('Open CRM').count(), 0)
    await press('Open HRMS')
    await button('Open My HR').waitFor()
    assert.equal(await button('Open Staff').count(), 0)
    await page.goBack()
    await button('Open HRMS').waitFor()
    // An address outside the member's apps shows an access message, also after a reload.
    await page.goto(origin + '/crm/tasks')
    await page.getByText(/don’t have access/).waitFor()
    await page.reload()
    await page.getByText(/don’t have access/).waitFor()
  })

  useCase('ACC-03', 'Sign out', async ({ openTab }) => {
    const { page, button, press, signIn } = await openTab()
    await signIn('testemployee')
    await button('Open HRMS').waitFor()
    await press('Switch schools')
    await press('Sign out')
    await page.reload()
    await button('Sign in').waitFor()
  })

  useCase(
    'ACC-04',
    'See core ERP pages first and only the pages your role allows',
    async ({ openTab }) => {
      const { page, dialog, press, closed } = await openTab()
      const links = (tab) => tab.locator('aside nav .group, aside nav button').allTextContents()
      const school = [
        'Students',
        'Attendance',
        'Timetable',
        'Exams',
        'Certificates',
        'Fee billing',
        'Uniforms and books',
        'Transport',
        'Hostel',
        'Notices',
        'Notifications',
        'Family messages',
      ]
      const core = ['Core ERP', 'Accounting', 'Purchasing', 'Stock', 'Assets']
      await press('Open ERP')
      await page.getByRole('heading', { name: 'ERP', exact: true }).waitFor()
      assert.deepEqual(await links(page), ['ERP', ...core, 'School', ...school])
      for (const [name, login, role] of [
        ['Test Accountant', 'testaccounts', 'Accounts User'],
        ['Test Teacher', 'testteacher', 'Education User'],
      ]) {
        await page.goto(origin)
        await press('Team access')
        await press('New member')
        await dialog.getByLabel('Full name').fill(name)
        await dialog.getByLabel('Username').fill(login)
        await dialog.getByLabel('Password').fill(password)
        await dialog.getByRole('checkbox', { name: 'CRM User', exact: true }).click()
        await dialog.getByRole('checkbox', { name: role, exact: true }).click()
        await press('Save team member')
        await closed()
        await page.getByText(name, { exact: true }).waitFor()
      }
      const signedIn = async (login) => {
        const tab = await openTab()
        await tab.signIn(login)
        await tab.press('Open ERP')
        await tab.page.getByRole('heading', { name: 'ERP', exact: true }).waitFor()
        return tab.page
      }
      // Accounts staff keep the ledgers and collect fees, but see no student records.
      const accountant = await signedIn('testaccounts')
      assert.deepEqual(await links(accountant), [
        'ERP',
        ...core,
        'School',
        'Fee billing',
        'Uniforms and books',
        'Transport',
        'Hostel',
      ])
      // Teachers see the school day, with no core ERP heading at all.
      const teacher = await signedIn('testteacher')
      assert.deepEqual(await links(teacher), [
        'ERP',
        'School',
        'Students',
        'Attendance',
        'Timetable',
        'Exams',
        'Transport',
        'Hostel',
        'Family messages',
      ])
      await teacher.goto(origin + '/erp/accounting')
      await teacher.getByText(/don’t have access/).waitFor()
    },
  )

  useCase('ACC-05', 'Open school settings from any app', async ({ openTab }) => {
    const { page, button, press, app, open, heading } = await openTab()
    await app('CRM')
    await open('Leads')
    await press('School settings')
    await heading('Team access')
    assert.equal(await page.locator('aside').count(), 0)
    const tabs = page.getByRole('navigation', { name: 'School settings' })
    assert.equal(
      await tabs.getByRole('button', { name: 'Team access' }).getAttribute('aria-current'),
      'page',
    )
    await tabs.getByRole('button', { name: 'Audit log', exact: true }).click()
    await heading('Audit log')
    await tabs.getByRole('button', { name: 'Security', exact: true }).click()
    await heading('Security')
    assert.equal(await page.locator('aside').count(), 0)
    // Until My apps answers, the old page stays on screen. No app sidebar may show on it.
    await page.route(origin + '/', async (route) => {
      await delay(500)
      await route.continue()
    })
    await page.evaluate(() => {
      new MutationObserver(() => {
        if (!document.body.innerText.includes('Loading Apps…')) return
        const seen = document.querySelector('aside') ? 'sidebar' : 'no sidebar'
        if (sessionStorage.getItem('while-loading') !== 'sidebar')
          sessionStorage.setItem('while-loading', seen)
      }).observe(document.body, { childList: true, subtree: true })
    })
    await press('Apps')
    await button('Open CRM').waitFor()
    assert.equal(await page.evaluate(() => sessionStorage.getItem('while-loading')), 'no sidebar')
  })

  useCase('ACC-06', 'Add your own profile photo', async ({ openTab }) => {
    const { page, dialog, press, app, alert, savePhoto, fits } = await openTab()
    await press('Your account')
    await page.getByRole('button', { name: /^Add a photo of / }).click()
    const input = dialog.getByLabel('Photo file')
    await input.setInputFiles({
      name: 'notes.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from('Not a photo'),
    })
    await alert('could not be opened', page)
    // The arrow keys and the zoom place the photo without a mouse.
    await input.setInputFiles(await portrait(page, '#1b3f9e'))
    const place = page.getByRole('group', { name: /^Photo position/ })
    const image = place.locator('img')
    const before = await image.getAttribute('style')
    await place.press('ArrowUp')
    assert.notEqual(await image.getAttribute('style'), before)
    await page.getByLabel('Zoom').fill('2')
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('Photo editor')
    await page.setViewportSize({ width: 1440, height: 1000 })
    await savePhoto(await portrait(page, '#1b3f9e'))
    await dialog.getByRole('button', { name: /^Change photo of / }).waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.own-photo img').waitFor()
    await app('CRM')
    await page.locator('aside .profile img').waitFor()
    await page.locator('.own-photo img').waitFor()

    await press('Your account')
    await page.getByRole('button', { name: /^Change photo of / }).click()
    await press('Remove photo')
    await dialog.getByRole('button', { name: /^Add a photo of / }).waitFor()
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.own-photo img').count(), 0)
  })

  useCase('ACC-07', 'Choose the AI provider for teachers', async ({ openTab, call }) => {
    const { page, dialog, button, press, heading, fits } = await openTab()
    await press('School settings')
    await page
      .getByRole('navigation', { name: 'School settings' })
      .getByRole('button', { name: 'AI', exact: true })
      .click()
    await heading('AI')
    await heading('Teachers see sample text')
    for (const name of ['Claude', 'ChatGPT', 'Gemini', 'Custom provider'])
      await page
        .getByRole('region', { name, exact: true })
        .getByRole('button', { name: 'Add key' })
        .waitFor()
    // The demo never contacts an outside service, so a key cannot be added here.
    assert.ok(await button('Add key').first().isDisabled())
    await page.getByLabel('Requests a day').fill('0')
    await press('Save limit')
    await page.getByRole('alert').first().waitFor()
    await page.getByLabel('Requests a day').fill('40')
    await press('Save limit')
    await page.getByText('Daily limit saved').waitFor()
    await page.getByText(/of 40 requests today/).waitFor()
    await press('Turn AI off')
    await heading('AI is off')
    const { token } = (await call('demo', null, { school: 'maple' })).data
    assert.equal((await call('ai/status', token)).data.ready, false)
    await press('Use sample text')
    await heading('Teachers see sample text')
    assert.equal(await dialog.count(), 0)
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('AI settings')
  })

  useCase('ACC-08', 'Put the school’s address on everything it prints', async ({ openTab }) => {
    const { page, dialog, press, app, open, alert, heading, printed, row, fits } = await openTab()
    await press('School profile')
    await heading('School profile')
    await page.getByLabel('Address').fill('12 Lake Road, Hyderabad 500034')
    await page.getByLabel('Phone').fill('ask the office')
    await press('Save school profile')
    await alert('Use digits', page)
    await page.getByLabel('Phone').fill('040 2345 6789')
    await page.getByLabel('Board').fill('CBSE, New Delhi')
    await press('Save school profile')
    await page.getByText('School profile saved').waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('School profile')
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.reload()
    await heading('School profile')
    assert.equal(await page.getByLabel('Phone').inputValue(), '040 2345 6789')
    await press('Apps')
    await app('ERP')
    await open('Fee billing')
    await page.getByLabel('Search', { exact: true }).fill('Fernandes')
    await row('Fernandes')
      .filter({ hasText: 'Admission' })
      .getByRole('button', { name: /^Open bill/ })
      .first()
      .click()
    const print = () =>
      dialog
        .getByRole('button', { name: /^Print receipt/ })
        .first()
        .click()
    await printed(print, '12 Lake Road, Hyderabad 500034')
    const paper = await page.evaluate(() => window.printedText)
    assert.match(paper, /Affiliated to CBSE, New Delhi/)
    assert.match(paper, /Phone: 040 2345 6789/)
    assert.doesNotMatch(paper, /demo/i)
  })

  useCase('ACC-09', 'Print the school logo', async ({ openTab }) => {
    const { page, dialog, press, app, open, alert, heading, printed, row } = await openTab()
    await press('School profile')
    await heading('School profile')
    const logo = page.getByLabel('Logo file')
    await logo.setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('no') })
    await alert('could not be opened as a picture', page)
    await logo.setInputFiles(await portrait(page, '#1b3f9e'))
    await page.getByText('Logo saved').waitFor()
    await page.locator('main .school-logo').waitFor()
    await press('Apps')
    await app('ERP')
    await open('Fee billing')
    await page.getByLabel('Search', { exact: true }).fill('Fernandes')
    await row('Fernandes')
      .filter({ hasText: 'Admission' })
      .getByRole('button', { name: /^Open bill/ })
      .first()
      .click()
    // The page waits for the logo before it prints.
    await page.evaluate(() => {
      window.print = () => {
        const image = document.querySelector('.receipt-sheet .school-logo')
        window.logoWidth = image?.complete ? image.naturalWidth : 0
        window.dispatchEvent(new Event('afterprint'))
      }
    })
    await press('Print bill')
    // 600 by 800 becomes 180 by 240, which keeps its shape.
    await page.waitForFunction(() => window.logoWidth === 180)
    await printed(() => dialog.getByRole('button', { name: 'Print bill' }).click(), 'Fee bill')
  })

  useCase('ACC-10', 'Show GST on a bill', async ({ openTab }) => {
    const tab = await openTab()
    const { page, dialog, press, app, open, alert, choose, closed, printed, row, button } = tab
    await press('School profile')
    await page.getByLabel(/^GST number/).fill('36ABC')
    await press('Save school profile')
    await alert('Check the GST number', page)
    await page.getByLabel(/^GST number/).fill('36abcde1234f1z5')
    await press('Save school profile')
    await page.getByText('School profile saved').waitFor()
    await press('Apps')
    await app('ERP')
    await open('Fee billing')
    await press('New fee plan')
    await dialog.getByLabel('Plan name').fill('Bus with GST')
    await dialog.getByLabel('Academic year').fill('2026')
    await choose(dialog, 'Class', 'Class 5')
    const fee = dialog.getByRole('group', { name: 'Fee 1' })
    await fee.getByLabel('Fee', { exact: true }).fill('School bus')
    await choose(fee, 'Income account', 'Transport fees')
    await fee.getByLabel('Amount').fill('1050')
    await choose(fee, 'GST', '5%')
    await press('Create fee plan')
    await closed()
    await button('Issue bills for Bus with GST').click()
    await dialog.getByLabel('Term or month').fill('Bus June')
    await dialog.getByRole('button', { name: 'Issue bills' }).click()
    await closed()
    await page.getByLabel('Search', { exact: true }).fill('Bus June')
    await row('Bus June')
      .getByRole('button', { name: /^Open bill/ })
      .first()
      .click()
    await dialog.getByText('Includes ₹50 GST at 5%').waitFor()
    await printed(() => press('Print bill'), '36ABCDE1234F1Z5')
    const paper = await page.evaluate(() => window.printedText)
    assert.match(paper, /Tax invoice/)
    assert.match(paper, /₹1,000[\s\S]*5%[\s\S]*₹25[\s\S]*₹25[\s\S]*₹1,050/)
    await page.keyboard.press('Escape')
    await closed()
    await press('Collections')
    await page.getByRole('region', { name: 'GST on bills' }).getByText('₹1,000').waitFor()
  })
}
