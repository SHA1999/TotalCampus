import { nameParents, portrait } from './data.mjs'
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
    await press(/switch schools$/)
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
      assert.deepEqual(await links(page), ['Overview', ...core, 'School', ...school])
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
        'Overview',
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
        'Overview',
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
        if (!document.body.innerText.includes('Loading Home…')) return
        const seen = document.querySelector('aside') ? 'sidebar' : 'no sidebar'
        if (sessionStorage.getItem('while-loading') !== 'sidebar')
          sessionStorage.setItem('while-loading', seen)
      }).observe(document.body, { childList: true, subtree: true })
    })
    await press('Home')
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
    // The school decides what teachers may use, and can read what AI is told.
    const { token } = (await call('demo', null, { school: 'maple' })).data
    const uses = page.getByRole('region', { name: 'What teachers can use' })
    await uses.getByText('Read the instructions AI follows').first().click()
    await uses.getByText(/exactly one right answer/).waitFor()
    await uses.getByRole('checkbox', { name: 'Draft lessons' }).click()
    await uses.getByLabel(/own instructions/).fill('Use British spelling.')
    await press('Save changes')
    await page.getByText('Changes saved').waitFor()
    assert.deepEqual((await call('ai/status', token)).data.features, ['Quiz', 'Class advice'])
    await uses.getByRole('checkbox', { name: 'Draft lessons' }).click()
    await uses.getByLabel(/own instructions/).fill('')
    await press('Save changes')
    await page.waitForFunction(() => !document.querySelector('[name=guidance]').value)
    await fits('AI settings')
    await press('Turn AI off')
    await heading('AI is off')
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
    await press('Home')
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
    const shared = await openTab()
    await shared.page.goto(new URL('/family/maple?forgot', page.url()).href)
    await shared.page.getByRole('img', { name: 'School logo' }).waitFor()
    await press('Home')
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
    await press('Home')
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
    // Class 5 has two students by now.
    await page.getByRole('region', { name: 'GST on bills' }).getByText('₹2,000').waitFor()
  })

  useCase('ACC-11', 'Add a second branch and admit a student to it', async ({ openTab, call }) => {
    const tab = await openTab()
    const { page, dialog, press, app, open, alert, heading, choose, closed, row, phone, see } = tab
    await press('Branches')
    await heading('Branches')
    await see('Main branch')
    // The branch the school starts with only needs a name.
    await press('Edit Main branch')
    await dialog.getByLabel('Name').fill('Baner')
    await press('Save branch')
    await closed()
    await press('Add branch')
    await dialog.getByLabel('Name').fill('baner')
    await dialog.getByRole('button', { name: 'Add branch' }).click()
    await alert('already has this name')
    await dialog.getByLabel('Name').fill('Kondapur')
    await dialog.getByLabel('Address (optional)').fill('4 Lake View Road, Kondapur')
    await dialog.getByRole('button', { name: 'Add branch' }).click()
    await closed()
    await row('Kondapur').getByText('Open').waitFor()
    await phone('Branches', () => see('Kondapur'))
    // Each branch has its own sections, even with the same name.
    await press('Home')
    await app('ERP')
    await open('Students')
    for (const branch of ['Baner', 'Kondapur']) {
      await press('Create section')
      await choose(dialog, 'Branch', branch)
      await choose(dialog, 'Class', 'Class 11')
      await dialog.getByLabel('Section name').fill('Q')
      await dialog.getByLabel('Capacity').fill('30')
      await dialog.getByRole('button', { name: 'Create section' }).click()
      await closed()
    }
    await page.getByRole('combobox', { name: 'Filter section' }).click()
    for (const branch of ['Baner', 'Kondapur'])
      await page.getByRole('option', { name: new RegExp('Q, ' + branch) }).waitFor()
    await page.keyboard.press('Escape')
    // The desk says which branch, and offers only that branch's sections.
    await press('Home')
    await app('CRM')
    await open('Admissions')
    await press('Admit a walk-in')
    await dialog.getByLabel('Student name').fill('Ila Banerjee')
    await choose(dialog, 'Class', 'Class 11')
    await nameParents(tab, dialog, { father: 'Joy Banerjee' })
    await dialog.getByLabel('Mobile number').fill('9833300177')
    await press('Open admission case')
    await alert('Branch is required')
    await choose(dialog, 'Branch', 'Kondapur')
    await press('Open admission case')
    await dialog.getByText(/opened at the desk/).waitFor({ timeout: 20_000 })
    await choose(dialog, 'Branch the student joins', 'Baner')
    await dialog.getByText('Baner chosen for the student').waitFor({ timeout: 20_000 })
    await phone('Admission case')
    await page.keyboard.press('Escape')
    await closed()
    // The branch is on the lead too.
    await open('Leads')
    await choose(page, 'Filter branch', 'Baner')
    await row('Ila Banerjee').first().waitFor()
    await choose(page, 'Filter branch', 'Kondapur')
    await row('Ila Banerjee').waitFor({ state: 'detached' })
    // A family is asked on the school's own form.
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    const { version } = (await call('workspace', admin)).data.crm.capture
    const opened = { action: 'capture', version, open: true, grades: [11], intro: '' }
    assert.equal((await call('crm', admin, opened)).status, 201)
    const form = await openTab()
    await form.page.goto(new URL('/apply/maple/enquire', form.page.url()).href)
    await form.page.getByRole('combobox', { name: 'Branch' }).waitFor()
    await form.phone('Enquiry form')
  })

  useCase(
    'ACC-12',
    'Let someone work at one branch, with a fee plan of its own',
    async ({ openTab, call }) => {
      const { page, dialog, press, closed, see, phone } = await openTab()
      await press('Team access')
      await press('New member')
      await dialog.getByLabel('Full name').fill('Kiran Rao')
      await dialog.getByLabel('Username').fill('kirankondapur')
      await dialog.getByLabel('Password').fill(password)
      await dialog.getByRole('checkbox', { name: 'CRM User', exact: true }).click()
      for (const role of ['CRM Manager', 'Accounts Manager'])
        await dialog.getByRole('checkbox', { name: role, exact: true }).click()
      const branches = dialog.getByRole('group', { name: 'Branches' })
      await branches.getByRole('checkbox', { name: 'Kondapur' }).click()
      await phone('Branches of a team member')
      await press('Save team member')
      await closed()
      await see(/· Kondapur/)
      const admin = (await call('demo', null, { school: 'maple' })).data.token
      const { branches: all } = (await call('workspace', admin)).data
      const { id: branchId } = all.find((b) => b.name === 'Kondapur')
      const lead = { guardian: 'Mira Paul', phone: '9833300188', source: 'Referral', grade: 11 }
      const child = { ...lead, id: crypto.randomUUID(), student: 'Rishi Paul', branchId }
      const added = await call('enquiries', admin, { ...child, followUp: null, note: '' })
      assert.equal(added.status, 201)

      const kiran = await openTab()
      await kiran.signIn('kirankondapur')
      await kiran.app('CRM')
      await kiran.open('Leads')
      await kiran.row('Rishi Paul').first().waitFor()
      // Ila joins Baner, so Kiran cannot find her.
      await kiran.page.getByLabel('Search', { exact: true }).fill('Ila Banerjee')
      await kiran.row('Rishi Paul').waitFor({ state: 'detached' })
      assert.equal(await kiran.page.getByText('Ila Banerjee', { exact: true }).count(), 0)
      // A fee plan of this branch only.
      await kiran.press('Home')
      await kiran.app('ERP')
      await kiran.open('Fee billing')
      await kiran.press('New fee plan')
      await kiran.dialog.getByLabel('Plan name').fill('Kondapur day scholar')
      await kiran.dialog.getByLabel('Academic year').fill('2026')
      await kiran.choose(kiran.dialog, 'Class', 'Class 11')
      const branch = kiran.dialog.getByRole('combobox', { name: 'Branch' })
      assert.match(await branch.textContent(), /Kondapur/)
      const fee = kiran.dialog.getByRole('group', { name: 'Fee 1' })
      await fee.getByLabel('Fee', { exact: true }).fill('Tuition')
      await fee.getByLabel('Amount').fill('9000')
      await kiran.phone('Fee plan of a branch')
      await kiran.press('Create fee plan')
      await kiran.closed()
      await kiran.button('Issue bills for Kondapur day scholar').waitFor()
      await page.close()
    },
  )

  useCase('ACC-13', 'Turn online payment on or off for the school', async ({ openTab }) => {
    const { page, press, button, confirm, heading, phone, see } = await openTab()
    await press('Payments')
    await heading('Payments')
    await see('Practice payments are on')
    // The demo keeps no real keys.
    assert.ok(await button('Add keys').first().isDisabled())
    await press('Turn off')
    await page.getByRole('heading', { name: 'Online payment is off' }).waitFor()
    await phone('Payments')
    await press('Practise without money')
    await confirm.getByText(/without paying/).waitFor()
    await confirm.getByRole('button', { name: 'Turn on practice payments' }).click()
    await see('Practice payments are on')
  })

  useCase('ACC-14', 'See what each branch earns and spends', async ({ openTab }) => {
    const tab = await openTab()
    const { page, dialog, press, choose, closed, alert, app, open, row, phone } = tab
    await app('ERP')
    await open('Accounting')
    await press('New journal entry')
    await dialog.getByLabel('Description').fill('Power for both branches')
    const line = (n) => dialog.getByRole('group', { name: 'Line ' + n })
    await press('Add line')
    for (const [n, account, side, amount] of [
      [1, '5020 Rent and utilities', 'Debit', '600'],
      [2, '5020 Rent and utilities', 'Debit', '400'],
      [3, '1010 Bank account', 'Credit', '1000'],
    ]) {
      await choose(line(n), 'Account', account)
      await line(n).getByLabel(side).fill(amount)
    }
    await press('Post entry')
    await alert('Choose a branch, or Shared, for every line')
    // The first choice fills the other lines, and each can be changed.
    await choose(line(1), 'Branch', 'Baner')
    await choose(line(2), 'Branch', 'Kondapur')
    await choose(line(3), 'Branch', 'Shared by the whole school')
    await phone('Journal entry with branches')
    await press('Post entry')
    await closed()
    await row('Power for both branches').getByText('Rent and utilities · Kondapur').waitFor()
    // Side by side, with the school as their sum.
    await press('Income and expenditure')
    const cells = row('Rent and utilities').locator('td')
    await cells.first().waitFor()
    const labels = await cells.evaluateAll((all) => all.slice(1).map((x) => x.dataset.label))
    assert.deepEqual(labels, ['Baner', 'Kondapur', 'Shared', 'School'])
    const [baner, kondapur, shared, school] = (await cells.allTextContents())
      .slice(1)
      .map((text) => Number(text.replace(/[^\d.-]/g, '')))
    assert.equal(baner + kondapur + shared, school)
    assert.equal(kondapur, 400)
    await phone('Branches side by side')
    // One branch, and from there its own entries.
    await choose(page, 'Filter branch', 'Kondapur')
    await press('Rent and utilities')
    await row('Power for both branches').waitFor()
    await choose(page, 'Filter branch', 'Shared')
    await row('Power for both branches').waitFor({ state: 'detached' })

    // A supplier's bill says who pays for it.
    await open('Purchasing')
    await press('New bill')
    await choose(dialog, 'Supplier')
    await dialog.getByLabel('Supplier’s bill number').fill('KON-1')
    await choose(line(1), 'Type', 'Expense')
    await line(1).getByLabel('What is it?').fill('Gate repair')
    await choose(line(1), 'Account', 'Other expenses')
    await line(1).getByLabel('Price each').fill('250')
    await press('Save bill')
    await alert('Branch is required')
    await choose(dialog, 'Branch', 'Kondapur')
    await phone('Supplier bill of a branch')
    await press('Save bill')
    await closed()
    await row('KON-1').getByText('Kondapur').waitFor()

    // Kiran works at Kondapur and sees that part only.
    const kiran = await openTab()
    await kiran.signIn('kirankondapur')
    await kiran.app('ERP')
    await kiran.open('Accounting')
    await kiran.row('Power for both branches').getByText('₹400').waitFor()
    assert.equal(await kiran.page.getByText('₹600', { exact: true }).count(), 0)
    await kiran.press('Balance sheet')
    await kiran.see(
      'This report covers the whole school. Someone who works at every branch can open it.',
    )
    await kiran.open('Purchasing')
    await kiran.row('KON-1').waitFor()
    assert.equal(await kiran.row('INV-77').count(), 0)
  })
}
