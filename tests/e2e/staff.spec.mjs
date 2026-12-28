import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { teacher } from './data.mjs'

async function hrms(openTab, section) {
  const tab = await openTab()
  await tab.app('HRMS')
  await tab.open(section)
  return tab
}

export default function staffUseCases(useCase) {
  useCase('HR-01', 'Add a staff member and link their sign-in', async ({ openTab }) => {
    const { page, dialog, press, button, choose, closed, alert, row, open } = await hrms(
      openTab,
      'My HR',
    )
    await page.getByText('not linked to a staff record', { exact: false }).waitFor()
    await open('Staff')
    await page.getByText('No staff records yet.').waitFor()
    await button('New staff member').press('Enter')
    await dialog.getByLabel('Full name').fill(teacher)
    await dialog.getByLabel('Staff number').fill('T 1')
    await dialog.getByLabel('Role').fill('Principal')
    await dialog.getByLabel('Department').fill('Office')
    await dialog.getByLabel('Joined', { exact: true }).fill('01/04/2020')
    await choose(dialog, 'Sign-in', 'Ananya Rao (staff-maple)')
    await press('Save staff member')
    await alert('such as T-014')
    await dialog.getByLabel('Staff number').fill('T-1')
    await press('Save staff member')
    await closed()
    await row(teacher).getByText('Principal').waitFor()
  })

  useCase('HR-02', 'Ask for leave as an employee', async ({ openTab }) => {
    const { page, dialog, press, closed } = await hrms(openTab, 'My HR')
    await press('Request leave')
    await dialog.getByText('12 of 12 days left this year.').waitFor()
    await dialog.getByLabel('Half day').click()
    await dialog.getByLabel('Reason').fill('Dentist visit')
    await press('Save request')
    await closed()
    await page.getByText('Casual leave: 11.5 days left', { exact: false }).waitFor()
  })

  useCase('HR-03', 'Approve staff leave and manage leave types', async ({ openTab }) => {
    const { dialog, press, closed, row } = await hrms(openTab, 'Staff leave')
    await row('Dentist visit').getByText('0.5 days').waitFor()
    await row('Dentist visit').getByRole('button', { name: 'Approve' }).press('Enter')
    await row('Dentist visit').getByText('Approved').waitFor()
    await press('Balances')
    await row(teacher).getByText('11.5 of 12').waitFor()
    await press('Types')
    await press('Edit Sick leave')
    await dialog.getByLabel('Days a year').fill('8')
    await press('Save type')
    await closed()
    await row('Sick leave').getByText('8', { exact: true }).waitFor()
  })

  useCase('HR-04', 'Mark daily staff attendance', async ({ openTab }) => {
    const { page, press, button, choose, row } = await hrms(openTab, 'Staff attendance')
    await row(teacher).getByText('Casual leave, half day').waitFor()
    assert.ok(await button('Save attendance').isDisabled())
    await press('Mark the rest present')
    await choose(page, 'Attendance for ' + teacher, 'Half day')
    await press('Save attendance')
    await page.getByText('Staff attendance saved').waitFor()
  })

  useCase('HR-05', 'Set a staff member’s monthly salary', async ({ openTab }) => {
    const { page, dialog, press, button, closed } = await hrms(openTab, 'Payroll')
    await page.getByText('No salary yet, so not included: Ananya Rao.', { exact: false }).waitFor()
    assert.ok(await button('Finalise payroll').isDisabled())
    await press('Salaries')
    await press('Set salary for ' + teacher)
    await dialog.getByRole('group', { name: 'Line 1' }).getByLabel('Amount').fill('50000')
    await press('Add line')
    const second = dialog.getByRole('group', { name: 'Line 2' })
    await second.getByLabel('Name').fill('Provident fund')
    await second.getByLabel('Amount').fill('1800.50')
    await dialog.getByText('₹48,199.50').waitFor()
    await press('Save salary')
    await closed()
  })

  useCase('HR-06', 'Run the month’s payroll and print payslips', async ({ openTab }) => {
    const { page, press, button, confirm, row, printed, open } = await hrms(openTab, 'Payroll')
    await press('Payslips')
    // The half day is paid leave, so the month is paid in full.
    await row(teacher).getByText('₹48,199.50').waitFor()
    await press('Finalise payroll')
    await confirm.getByRole('button', { name: 'Finalise payroll' }).click()
    await page.getByText('Ready to post', { exact: false }).waitFor()
    await printed(() => button('Print payslip for ' + teacher).click(), 'Net pay ₹48,199.50')
    // The employee sees the same payslip in My HR.
    await open('My HR')
    await press('Payslips')
    await page.getByText('₹48,199.50').waitFor()
  })

  useCase('HR-07', 'Post payroll to the accounts and pay it', async ({ openTab }) => {
    const { page, dialog, press, closed, switchApp, open } = await hrms(openTab, 'Payroll')
    await switchApp('ERP')
    await open('Accounting')
    await press('Payroll')
    await page.getByRole('button', { name: 'Post for' }).click()
    await press('Post payroll')
    await closed()
    await page.getByRole('button', { name: 'Record payment for' }).click()
    await press('Save payment')
    await closed()
    await page.getByRole('cell', { name: /Paid.*PR\/.*PY\// }).waitFor()
    await page.getByRole('button', { name: 'Reverse for' }).click()
    await dialog.getByLabel('Reason').fill('Wrong date')
    await press('Reverse payment')
    await closed()
    await page.getByRole('button', { name: 'Record payment for' }).waitFor()
  })

  useCase('HR-08', 'Import staff records from a spreadsheet', async ({ openTab }) => {
    const { page, dialog, press, closed, row } = await hrms(openTab, 'Staff')
    await press('Import staff')
    const file = (text) => ({ name: 'staff.csv', mimeType: 'text/csv', buffer: Buffer.from(text) })
    const header = 'code,name,designation,department,joined\n'
    await dialog
      .getByLabel('CSV file')
      .setInputFiles(file(header + 'T 9,Farah Qureshi,Teacher,Science,2024-06-01\n'))
    await dialog.getByText('need fixing before anything is saved', { exact: false }).waitFor()
    assert.ok(await dialog.getByRole('button', { name: /^Import/ }).isDisabled())
    await dialog
      .getByLabel('CSV file')
      .setInputFiles(file(header + 'T-014,Farah Qureshi,Teacher,Science,2024-06-01\n'))
    await dialog.getByText('1 of 1 rows ready').waitFor()
    await press('Import 1 staff member')
    await closed()
    await page.getByText('1 staff members added').waitFor()
    await row('Farah Qureshi').getByText('Teacher').waitFor()
  })

  useCase('HR-09', 'Complete a staff member’s profile', async ({ openTab }) => {
    const { page, dialog, press, choose, closed, alert, open, phone, heading } = await hrms(
      openTab,
      'Staff',
    )
    await page.getByRole('link', { name: teacher, exact: true }).click()
    await heading(teacher)
    await press('Edit work details')
    await choose(dialog, 'Category', 'Teaching')
    await choose(dialog, 'Employment type', 'Permanent')
    await choose(dialog, 'Reports to', 'Farah Qureshi (T-014)')
    await dialog.getByLabel('Work email').fill('ananya@school.example')
    await dialog.getByLabel('Probation ends', { exact: false }).first().fill('01/03/2020')
    await press('Save staff member')
    await alert('Probation cannot end before the joining date.')
    await dialog.getByLabel('Probation ends', { exact: false }).first().fill('01/10/2020')
    await press('Save staff member')
    await closed()
    const work = page.getByRole('region', { name: 'Work' })
    await work.getByText('Farah Qureshi').waitFor()
    await work.getByText('1 Oct 2020').waitFor()
    await press('Edit personal details')
    await dialog.getByLabel('Date of birth', { exact: true }).fill('14/02/1985')
    await dialog.getByLabel('Personal phone').fill('98111 00777')
    await dialog.getByLabel('Current address').fill('12 Quiet Lane, Pune')
    await dialog.getByLabel('The permanent address is the same').click()
    const contact = dialog.getByRole('group', { name: 'Emergency contact 1' })
    await contact.getByLabel('Name').fill('Vikram Rao')
    await press('Save personal details')
    await alert('Fill in all three boxes of emergency contact 1')
    await contact.getByLabel('Relationship').fill('Brother')
    await contact.getByLabel('Phone').fill('9811100778')
    await press('Save personal details')
    await closed()
    const personal = page.getByRole('region', { name: 'Personal details' })
    await personal.getByText('Vikram Rao, Brother').waitFor()
    assert.equal(await personal.getByText('12 Quiet Lane, Pune').count(), 2)
    await phone('Staff profile')
    // The employee sees the same details, read only.
    await open('My HR')
    await press('My details')
    await page.getByText('Vikram Rao, Brother').waitFor()
    assert.equal(await page.getByRole('button', { name: /^Edit/ }).count(), 0)
  })

  useCase('HR-10', 'Read the staff reports and download one', async ({ openTab }) => {
    const { page, press, button, open, phone, see } = await hrms(openTab, 'Staff reports')
    const table = (name) => page.getByRole('region', { name, exact: true })
    await table('By department').getByText('Office').waitFor()
    await press('Probation')
    await table('Waiting for confirmation').getByText('Overdue by', { exact: false }).waitFor()
    await press('Attendance register')
    await table('Register').getByRole('link', { name: teacher }).waitFor()
    await phone('Attendance register')
    await press('Salary register')
    await table('Register').waitFor({ state: 'detached' })
    await page.getByRole('cell', { name: '₹48,199.50' }).first().waitFor()
    await phone('Salary register')
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      button('Download CSV').click(),
    ])
    assert.match(file.suggestedFilename(), /^salary-register-20\d\d-\d\d\.csv$/)
    const text = readFileSync(await file.path(), 'utf8')
    assert.match(text, /"Name","Role","Department","Days paid","Basic salary|"Name","Role"/)
    assert.match(text, /"48199\.50"/)
    await see('Report downloaded')
    await open('My HR')
  })

  useCase('HR-11', 'Turn off the sign-in of someone who has left', async ({ openTab, call }) => {
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    const account = { login: 'farahq', password: 'samplepassphrase123' }
    const member = { action: 'staff', name: 'Farah Qureshi', active: true, role: 'Employee' }
    assert.equal((await call('crm', admin, { ...member, ...account })).status, 201)
    const enter = () => call('login', null, { school: 'maple', ...account })
    assert.equal((await enter()).status, 201)
    const { page, dialog, press, choose, closed, row } = await hrms(openTab, 'Staff')
    await press('Edit Farah Qureshi')
    await choose(dialog, 'Sign-in', 'Farah Qureshi (farahq)')
    const yesterday = new Date(Date.now() - 86_400_000)
    const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata' }).format(yesterday)
    await dialog.getByLabel('Last day (optional)', { exact: true }).fill(day)
    await press('Save staff member')
    await closed()
    await press('Left')
    await row('Farah Qureshi').getByText('Turned off').waitFor()
    await page.getByRole('link', { name: 'Farah Qureshi' }).click()
    await page.getByText('farahq was turned off after the last day.').waitFor()
    assert.notEqual((await enter()).status, 201)
  })

  useCase('HR-12', 'Add bank and tax numbers of a staff member', async ({ openTab }) => {
    const { page, dialog, press, closed, alert, open, phone, heading } = await hrms(
      openTab,
      'Staff',
    )
    await page.getByRole('link', { name: teacher, exact: true }).click()
    await heading(teacher)
    await press('Add numbers')
    await dialog.getByLabel('Account holder').fill('Ananya Rao')
    await dialog.getByLabel('IFSC').fill('hdfc0001234')
    await dialog.getByLabel('Bank account number', { exact: true }).fill('001234567890')
    await dialog.getByLabel('Bank account number again', { exact: false }).fill('001234567809')
    await dialog.getByLabel('PAN').fill('ABCCD1234E')
    await press('Save numbers')
    await alert('The two account numbers are not the same')
    await dialog.getByLabel('Bank account number again', { exact: false }).fill('0012 3456 7890')
    await press('Save numbers')
    await alert('The PAN of a person looks like ABCPD1234E.')
    await dialog.getByLabel('PAN').fill('ABCPD1234E')
    await dialog.getByLabel('UAN (PF)', { exact: false }).fill('100020003000')
    await phone('Bank and tax numbers form')
    await press('Save numbers')
    await closed()
    const numbers = page.getByRole('region', { name: 'Bank and tax numbers' })
    await numbers.getByText('•••• 7890').waitFor()
    assert.equal(await numbers.getByText('001234567890').count(), 0)
    await press('Show numbers')
    await numbers.getByText('001234567890').waitFor()
    await numbers.getByText('ABCPD1234E').waitFor()
    await phone('Bank and tax numbers')
    await press('Hide numbers')
    await numbers.getByText('•••• 234E').waitFor()
    // The employee sees the masked numbers only.
    await open('My HR')
    await press('My details')
    await page.getByText('•••• 7890').waitFor()
    assert.equal(await page.getByRole('button', { name: 'Show numbers' }).count(), 0)
  })
}
