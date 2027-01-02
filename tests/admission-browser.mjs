import assert from 'node:assert/strict'

const day = (offset) => {
  const d = new Date(Date.now() + offset * 86_400_000)
  const [y, m, dd] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
    .format(d)
    .split('-')
  return `${dd}/${m}/${y}`
}

// Starts and ends in CRM as the Maple Grove administrator.
export async function admissionJourney({
  page,
  button,
  snap,
  dialog,
  choose,
  switchProduct,
  openTab,
  seed,
}) {
  const narrow = async (target, name) => {
    await target.setViewportSize({ width: 390, height: 844 })
    assert.ok(
      await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      name + ' overflow',
    )
    await target.screenshot({ path: '.local/admission-' + name + '-mobile.png', fullPage: true })
    await target.setViewportSize({ width: 1440, height: 1000 })
  }
  await switchProduct('CRM')
  // Online applications are a tab of the Admissions desk.
  await page.locator('aside nav').getByRole('button', { name: 'Admissions', exact: true }).click()
  await page.getByRole('button', { name: 'Online applications', exact: true }).click()
  await page.getByRole('heading', { name: 'Applications', exact: true }).waitFor()
  await page.getByText('Online applications are closed.').waitFor()

  await button('Admission settings').click()
  await dialog.getByRole('checkbox', { name: 'Class 3', exact: true }).click()
  await dialog.getByLabel('Application fee in rupees').fill('500')
  await button('Save settings').click()
  await dialog.waitFor({ state: 'hidden' })
  // Saved closed: the form stays closed until the box is ticked.
  await page.getByText('Online applications are closed.').waitFor()
  await button('Admission settings').click()
  await dialog.getByText('Accept applications on the public form').click()
  await button('Save settings').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByText(/Open for Class 3/).waitFor()

  await button('Interview slots').click()
  await dialog.getByLabel('Place').fill('Room 4')
  await dialog.getByLabel('Date', { exact: true }).fill(day(3))
  await dialog.getByLabel('Families per slot').fill('2')
  await button('Add slot').click()
  await dialog.getByText('0 of 2 booked').waitFor()
  await snap('admission-slots')
  await button('Done').click()
  await dialog.waitFor({ state: 'hidden' })

  // A family applies from a new tab without signing in.
  const tab = await openTab()
  await tab.goto(new URL('/apply/maple', page.url()).href)
  await tab.getByRole('heading', { name: /Apply for admission in/ }).waitFor()
  assert.equal(await tab.getByRole('button', { name: 'Open CRM' }).count(), 0)
  const form = tab.getByRole('form', { name: 'Application form' })
  await form.getByLabel('Full name').first().fill('Rhea Kapur')
  await form.getByLabel('Date of birth', { exact: true }).fill('12/04/2018')
  await form.getByLabel('Full name').nth(1).fill('Nina Kapur')
  await form.getByLabel('Mobile number').fill('12345')
  await tab.getByRole('button', { name: 'Send application' }).click()
  await tab.getByRole('alert').filter({ hasText: '10 digit mobile number' }).waitFor()
  await form.getByLabel('Mobile number').fill('9811100077')
  await tab.getByRole('button', { name: 'Add a document', exact: true }).click()
  await form.getByLabel('Birth certificate details').fill('Original and one copy')
  await tab.screenshot({ path: '.local/admission-form.png', fullPage: true })
  await narrow(tab, 'form')
  await tab.getByRole('button', { name: 'Send application' }).click()
  await tab.getByRole('heading', { name: 'Application received' }).waitFor()
  const reference = await tab.locator('dt:has-text("Reference") + dd').innerText()
  const code = await tab.locator('dt:has-text("Access code") + dd').innerText()
  assert.match(reference, /^APP-\d{4}-\d+$/)
  assert.match(code, /^[A-Z2-9]{8}$/)
  await tab.screenshot({ path: '.local/admission-received.png', fullPage: true })

  // Staff review, book, record the fee and offer a place.
  await page.reload()
  await page.getByRole('heading', { name: 'Applications', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Open application of Rhea Kapur' }).click()
  await dialog.getByText(reference).waitFor()
  await snap('admission-review')
  await button('Book an interview or test').click()
  await dialog.getByText('Interview booked', { exact: false }).waitFor()
  await choose(dialog, 'Next step', 'Offer a place')
  await dialog.getByLabel('Offer open until', { exact: true }).fill(day(5))
  await button('Offer a place').click()
  await dialog.getByRole('alert').filter({ hasText: 'application fee' }).waitFor()
  await choose(dialog, 'Next step', 'Record the application fee')
  await dialog.getByLabel('Receipt or payment reference').fill('RCPT-1001')
  await button('Record the application fee').click()
  await dialog.getByText('Application fee paid (RCPT-1001)', { exact: false }).waitFor()
  await choose(dialog, 'Next step', 'Offer a place')
  await dialog.getByLabel('Offer open until', { exact: true }).fill(day(5))
  await button('Offer a place').click()
  await dialog.getByText(/Offer made/).waitFor()
  await button('Done').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Offers', exact: true }).first().click()
  await page.getByRole('button', { name: 'Open application of Rhea Kapur' }).waitFor()
  await narrow(page, 'desk')

  // The family accepts on the status page.
  await tab.getByRole('link', { name: 'Check application status' }).click()
  // The reference arrives from the link once the page is interactive.
  await tab.waitForFunction(
    (ref) => document.querySelector('input[name=reference]')?.value === ref,
    reference,
  )
  await tab.getByLabel('Access code').fill(code.toLowerCase())
  await tab.getByRole('button', { name: 'Check status' }).click()
  await tab.getByText('The school has offered a place', { exact: false }).waitFor()
  await tab.getByRole('button', { name: 'Accept the place' }).click()
  await tab.getByText('You accepted the offer', { exact: false }).waitFor()
  await narrow(tab, 'status')
  await tab.close()

  await page.reload()
  await page.getByRole('heading', { name: 'Applications', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Offers', exact: true }).first().click()
  await page.getByRole('button', { name: 'Open application of Rhea Kapur' }).click()
  await dialog.getByText('Family accepted the offer', { exact: false }).waitFor()
  await button('Start the admission case').click()
  await dialog.getByText('Admission case opened', { exact: false }).waitFor()
  await snap('admission-admitted')
  await button('Close').click()
  await dialog.waitFor({ state: 'hidden' })
  // The case creates Rhea's student record; a fixture stands in for it here.
  await seed('Rhea Kapur')

  // Certificates and ID cards in ERP.
  await switchProduct('ERP')
  await page.locator('aside nav').getByRole('button', { name: 'Certificates', exact: true }).click()
  await page.getByRole('heading', { name: 'Certificates', exact: true }).waitFor()
  await page.getByLabel('Search').fill('Rhea Kapur')
  await page.getByRole('button', { name: 'Bonafide certificate for Rhea Kapur' }).click()
  await dialog.getByLabel('Purpose (optional)').fill('Bank account')
  await button('Issue certificate').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('status').filter({ hasText: 'Bonafide certificate issued' }).waitFor()
  await page.getByRole('button', { name: 'Record leaving for Rhea Kapur' }).click()
  await dialog.getByLabel('Reason for leaving').fill('Family moved to Pune')
  await button('Record leaving').click()
  // Not placed in a section yet, so the server refuses.
  await dialog.getByRole('alert').filter({ hasText: 'section' }).waitFor()
  await button('Cancel').click()
  await dialog.waitFor({ state: 'hidden' })
  await button('Issued').click()
  await page
    .getByText(/^BC\/\d{4}\/\d{4}$/)
    .first()
    .waitFor()
  await snap('admission-certificates')
  await button('ID cards').click()
  await snap('admission-id-cards')
  await narrow(page, 'certificates')
  await switchProduct('CRM')
}
