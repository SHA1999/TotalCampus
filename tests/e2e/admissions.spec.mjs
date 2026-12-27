import assert from 'node:assert/strict'

// A date in India time, as dd/mm/yyyy, some days from today.
const day = (offset) => {
  const d = new Date(Date.now() + offset * 86_400_000)
  const [y, m, dd] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
    .format(d)
    .split('-')
  return `${dd}/${m}/${y}`
}
const applicant = 'Rhea Kapur'
// The reference and access code the family receives, used again when they check their status.
const receipt = {}

async function desk(openTab) {
  const tab = await openTab()
  await tab.app('CRM')
  // Online applications are a tab of the Admissions desk.
  await tab.open('Admissions')
  await tab.page.getByRole('button', { name: 'Online applications', exact: true }).click()
  await tab.page.getByRole('heading', { name: 'Applications', exact: true }).waitFor()
  return tab
}
const application = (page) => page.getByRole('button', { name: 'Open application of ' + applicant })

export default function admissionUseCases(useCase) {
  useCase(
    'ADM-01',
    'Open online applications with a fee and interview slots',
    async ({ openTab }) => {
      const { page, dialog, press, closed, alert } = await desk(openTab)
      await page.getByText('Online applications are closed.').waitFor()
      await press('Admission settings')
      await dialog.getByRole('checkbox', { name: 'Class 3', exact: true }).click()
      await dialog.getByLabel('Application fee in rupees').fill('500')
      await press('Save settings')
      await closed()
      // Saving without ticking the public form box keeps applications closed.
      await page.getByText('Online applications are closed.').waitFor()
      await press('Admission settings')
      await dialog.getByText('Accept applications on the public form').click()
      await press('Save settings')
      await closed()
      await page.getByText(/Open for Class 3/).waitFor()
      await press('Interview slots')
      // The message names the empty field, and goes away once a date is picked.
      await dialog.getByLabel('Place').fill('  ')
      await press('Add slot')
      await alert('Place needs at least 2 characters.')
      await dialog.getByLabel('Place').fill('Room 4')
      await press('Add slot')
      await alert('Date is required.')
      await press('Choose date')
      await press('Today')
      await dialog.getByRole('alert').waitFor({ state: 'detached' })
      await dialog.getByLabel('Date', { exact: true }).fill(day(-1))
      await press('Add slot')
      await alert('Choose a date and time in the future for this slot.')
      await dialog.getByLabel('Date', { exact: true }).fill(day(3))
      await dialog.getByLabel('Families per slot').fill('2')
      await press('Add slot')
      await dialog.getByText('0 of 2 booked').waitFor()
      await dialog.getByRole('button', { name: /^Close Interview slot/ }).click()
      await dialog.getByText('0 of 2 booked · closed').waitFor()
      await dialog.getByRole('button', { name: /^Reopen Interview slot/ }).click()
      await dialog.getByRole('button', { name: /^Close Interview slot/ }).waitFor()
      await press('Done')
    },
  )

  useCase('ADM-02', 'Apply online as a family without signing in', async ({ openTab }) => {
    const { page, alert, fits } = await openTab()
    await page.goto(new URL('/apply/maple', page.url()).href)
    await page.getByRole('heading', { name: /Apply for admission in/ }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Open CRM' }).count(), 0)
    const form = page.getByRole('form', { name: 'Application form' })
    await form.getByLabel('Full name').first().fill(applicant)
    await form.getByLabel('Date of birth', { exact: true }).fill('12/04/2018')
    await form.getByLabel('Full name').nth(1).fill('Nina Kapur')
    await form.getByLabel('Mobile number').fill('12345')
    await page.getByRole('button', { name: 'Send application' }).click()
    await alert('10 digit mobile number', page)
    await form.getByLabel('Mobile number').fill('9811100077')
    await page.getByRole('button', { name: 'Add a document', exact: true }).click()
    await form.getByLabel('Birth certificate details').fill('Original and one copy')
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('Application form')
    await page.getByRole('button', { name: 'Send application' }).click()
    await page.getByRole('heading', { name: 'Application received' }).waitFor()
    receipt.reference = await page.locator('dt:has-text("Reference") + dd').innerText()
    receipt.code = await page.locator('dt:has-text("Access code") + dd').innerText()
    assert.match(receipt.reference, /^APP-\d{4}-\d+$/)
    assert.match(receipt.code, /^[A-Z2-9]{8}$/)
  })

  useCase('ADM-07', 'Follow up an online application as an owned lead', async ({ openTab }) => {
    const tab = await openTab()
    await tab.app('CRM')
    await tab.open('Leads')
    await tab.page.getByLabel('Search', { exact: true }).fill(applicant)
    await tab.row(applicant).getByText('Applied').waitFor()
    await tab.row(applicant).click()
    await tab.page
      .getByText(/Online application APP-/)
      .first()
      .waitFor()
    await tab.page.getByRole('heading', { name: 'Owner', exact: true }).waitFor()
    await tab.page.getByText(/Ananya Rao · no rule matched/).waitFor()
  })

  useCase('ADM-03', 'Review an application and offer a place', async ({ openTab }) => {
    const { page, dialog, press, choose, alert, closed } = await desk(openTab)
    await application(page).click()
    await dialog.getByText(receipt.reference).waitFor()
    await press('Book an interview or test')
    await dialog.getByText('Interview booked', { exact: false }).waitFor()
    await choose(dialog, 'Next step', 'Offer a place')
    await dialog.getByLabel('Offer open until', { exact: true }).fill(day(5))
    await press('Offer a place')
    // The application fee must be paid first.
    await alert('application fee')
    await choose(dialog, 'Next step', 'Record the application fee')
    await dialog.getByLabel('Receipt or payment reference').fill('RCPT-1001')
    await press('Record the application fee')
    await dialog.getByText('Application fee paid (RCPT-1001)', { exact: false }).waitFor()
    await choose(dialog, 'Next step', 'Offer a place')
    await dialog.getByLabel('Offer open until', { exact: true }).fill(day(5))
    await press('Offer a place')
    await dialog.getByText(/Offer made/).waitFor()
    await press('Done')
    await closed()
    await page.getByRole('button', { name: 'Offers', exact: true }).first().click()
    await application(page).waitFor()
  })

  useCase(
    'ADM-04',
    'Check the application and accept the place as a family',
    async ({ openTab }) => {
      const { page, button } = await openTab()
      // The family follows the status link from their confirmation, which carries the reference.
      const link = new URL('/apply/maple/status', page.url())
      link.searchParams.set('ref', receipt.reference)
      await page.goto(link.href)
      await page.waitForFunction(
        (ref) => document.querySelector('input[name=reference]')?.value === ref,
        receipt.reference,
      )
      // Codes are accepted in any letter case.
      await page.getByLabel('Access code').fill(receipt.code.toLowerCase())
      await button('Check status').click()
      await page.getByText('The school has offered a place', { exact: false }).waitFor()
      await button('Accept the place').click()
      await page.getByText('You accepted the offer', { exact: false }).waitFor()
    },
  )

  useCase(
    'ADM-05',
    'Open the admission case of an applicant who accepted',
    async ({ openTab, seed }) => {
      const { page, dialog, press, closed } = await desk(openTab)
      await page.getByRole('button', { name: 'Offers', exact: true }).first().click()
      await application(page).click()
      await dialog.getByText('Family accepted the offer', { exact: false }).waitFor()
      await press('Start the admission case')
      await dialog.getByText('Admission case opened', { exact: false }).waitFor()
      await press('Close')
      await closed()
      // The same family is now an admission case on the desk.
      await page.getByRole('button', { name: 'Admission cases', exact: true }).click()
      await page.getByRole('button', { name: 'All', exact: true }).click()
      await page
        .getByRole('button', { name: 'Open onboarding of ' + applicant })
        .waitFor({ timeout: 20_000 })
      // CERT-01 works with Rhea as a student. The ONB use cases walk a case to the end; here a
      // fixture stands in for that.
      await seed(applicant)
    },
  )

  useCase('ADM-06', 'Import students from a spreadsheet', async ({ openTab }) => {
    const { page, dialog, press, closed } = await desk(openTab)
    await press('Import students')
    const file = (text) => ({
      name: 'students.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(text),
    })
    const header = 'student,birthDate,grade,guardian,relationship,phone,email\n'
    await dialog
      .getByLabel('CSV file')
      .setInputFiles(file(header + 'Asha Pillai,2016-02-14,5,Mohan Pillai,Father,12345,\n'))
    await dialog.getByText('need fixing before anything is saved', { exact: false }).waitFor()
    await dialog
      .getByLabel('CSV file')
      .setInputFiles(file(header + 'Asha Pillai,2016-02-14,5,Mohan Pillai,Father,9811100003,\n'))
    await dialog.getByText('1 of 1 rows ready').waitFor()
    await press('Import 1 student')
    await closed()
    await page.getByText('1 student imported').waitFor()
  })

  useCase('CERT-01', 'Issue a certificate and ID cards', async ({ openTab }) => {
    const { page, dialog, press, alert, closed, app, open, printed } = await openTab()
    await app('ERP')
    // The office records both parents as they are on the birth certificate.
    await open('Students')
    await page.getByLabel('Search', { exact: true }).fill(applicant)
    await page.getByRole('button', { name: 'Open student record for ' + applicant }).click()
    await press('Edit student details')
    await dialog.getByLabel('Mother’s name', { exact: true }).fill('Anita Kapur')
    await dialog.getByLabel('Father’s name', { exact: true }).fill('')
    await press('Save student details')
    await dialog.getByText('Anita Kapur').first().waitFor()
    await press('Done')
    await closed()
    const issue = () =>
      page.getByRole('button', { name: 'Bonafide certificate for ' + applicant }).click()
    await open('Certificates')
    await page.getByLabel('Search').fill(applicant)
    await issue()
    // A name that is missing is said before the paper is made.
    await dialog.getByText('The father’s name is not on record').waitFor()
    await press('Cancel')
    await closed()
    await open('Students')
    await page.getByLabel('Search', { exact: true }).fill(applicant)
    await page.getByRole('button', { name: 'Open student record for ' + applicant }).click()
    await press('Edit student details')
    await dialog.getByLabel('Father’s name', { exact: true }).fill('Ravi Kapur')
    await press('Save student details')
    await dialog.getByText('Ravi Kapur').first().waitFor()
    await press('Done')
    await closed()
    await open('Certificates')
    await page.getByLabel('Search').fill(applicant)
    await issue()
    await dialog.getByText('of Ravi Kapur and Anita Kapur').waitFor()
    await dialog.getByLabel('Purpose (optional)').fill('Bank account')
    await press('Issue certificate')
    await closed()
    await page.getByRole('status').filter({ hasText: 'Bonafide certificate issued' }).waitFor()
    // A student must be placed in a section before a leaving certificate.
    await page.getByRole('button', { name: 'Record that ' + applicant + ' left' }).click()
    await dialog.getByLabel('Reason for leaving').fill('Family moved to Pune')
    await press('Record leaving')
    await alert('section')
    await press('Cancel')
    await closed()
    await press('Issued')
    await page
      .getByText(/^BC\/\d{4}\/\d{4}$/)
      .first()
      .waitFor()
    await printed(
      () =>
        page
          .getByRole('button', { name: /^Print BC/ })
          .first()
          .click(),
      'of Ravi Kapur and Anita Kapur, is a bonafide student',
    )
    await press('ID cards')
    await page.getByText(applicant).first().waitFor()
  })
}
