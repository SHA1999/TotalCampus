import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { nameParents } from './data.mjs'

// Admission onboarding: a won deal becomes an active student. See docs/admission-onboarding.md.
const student = 'Kiara Menon'
const year =
  Number(
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date()).slice(0, 4),
  ) + 1
const shared = {}

async function desk(openTab) {
  const tab = await openTab()
  await tab.app('CRM')
  await tab.open('Admissions')
  return tab
}
const caseButton = (page) => page.getByRole('button', { name: 'Open onboarding of ' + student })
// Opens the case, picks a step and runs it. Returns the link the step copied, if any.
async function step(tab, view, name) {
  const { page, dialog, choose, press } = tab
  await page.getByRole('button', { name: view, exact: true }).click()
  await caseButton(page).click()
  await dialog.getByText(student).first().waitFor()
  // Copy link has its own button; the other steps are chosen from Next step.
  if (name !== 'Copy link') await choose(dialog, 'Next step', name)
  await press(name)
  const link = dialog.locator('.onboarding-link span')
  if (/link|sign-in details/.test(name)) {
    await link.waitFor()
    return new URL(await link.innerText())
  }
}
// The link names the public address; the test opens it on the local shell.
const local = (page, link) => new URL(link.pathname + link.search, page.url()).href
// A new browser confirms the mobile number again before the form opens.
async function enter(page) {
  await page.goto(local(page, shared.link))
  await page.getByText(/We sent a 6 digit code/).waitFor()
  const code = (await page.locator('.onboard-copy').innerText()).match(/Demo code: (\d{6})/)[1]
  await page.getByLabel('Code').fill(code)
  await page.getByRole('button', { name: 'Open the form' }).click()
}

export default function onboardingUseCases(useCase) {
  useCase(
    'ONB-01',
    'Set the Student ID format and the documents families upload',
    async ({ openTab }) => {
      const { page, dialog, press, closed, choose } = await desk(openTab)
      await press('Onboarding settings')
      await dialog.getByLabel('Student ID prefix').fill('MGS')
      // Staff check every case before the fee unless the school turns it off.
      assert.ok(await dialog.getByLabel(/Staff review every case/).isChecked())
      assert.ok(await dialog.getByLabel(/Send the form link to the family/).isChecked())
      await dialog.getByText(/^Next: SCH-/).waitFor()
      await press('Add a document')
      await dialog.getByLabel('Document', { exact: true }).fill('Birth certificate')
      await choose(dialog, 'Checked by', 'Automatic checks')
      await press('Save document rule')
      await dialog.getByText('Required · PDF, JPG, PNG · automatic check').waitFor()
      await press('Save settings')
      await closed()
      await press('Onboarding settings')
      await dialog.getByText(new RegExp(`^Next: MGS-${year}-0{5}1`)).waitFor()
      await press('Cancel')
      await closed()
      assert.ok(await page.getByRole('button', { name: 'Pending documents' }).isVisible())
    },
  )

  useCase('ONB-02', 'Start onboarding when a deal is won', async ({ openTab, call }) => {
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    const lead = randomUUID()
    const created = await call('enquiries', admin, {
      id: lead,
      student,
      guardian: 'Leela Menon',
      source: 'Referral',
      phone: '9833300021',
      email: 'leela.menon@example.test',
      grade: 4,
      followUp: null,
      note: '',
      profile: {
        birthDate: '2018-09-14',
        previousSchool: 'Green Fields',
        academicYear: `${year}-${String((year + 1) % 100).padStart(2, '0')}`,
        relationship: 'Mother',
        alternatePhone: '',
        city: 'Kochi',
        address: '12 Lake Road, Kochi',
        temperature: 'Hot',
        campaign: '',
        interests: '',
      },
    })
    assert.equal(created.status, 201, JSON.stringify(created.data))
    const plan = await call('erp/fee-plans', admin, {
      id: randomUUID(),
      year,
      grade: 4,
      name: `Admission ${year}`,
      items: [{ name: 'Admission fee', account: '4000', amount: 120_000 }],
    })
    assert.ok([200, 201].includes(plan.status), JSON.stringify(plan.data))
    const deal = await call('crm', admin, {
      action: 'deal',
      lead,
      stage: 'Won',
      title: 'Admission',
      amount: 120_000,
      due: `${year}-04-01`,
      probability: 100,
      reason: '',
    })
    assert.ok([200, 201].includes(deal.status), JSON.stringify(deal.data))
    const tab = await desk(openTab)
    const { page } = tab
    await page.getByRole('button', { name: 'Pending documents', exact: true }).click()
    await caseButton(page).waitFor({ timeout: 20_000 })
    // No connector is set up here, so the desk says the link has not reached the family.
    await page.getByText(/No email, SMS or WhatsApp connector is set up/).waitFor()
    await page
      .getByRole('row', { name: new RegExp(student) })
      .getByText('Link not sent yet')
      .waitFor()
    shared.link = await step(tab, 'Pending documents', 'Copy link')
    assert.match(shared.link.pathname, /^\/apply\/maple\/onboard$/)
    await tab.dialog
      .getByText(/Case ADM-\d{4}-\d{6} created\. No channel could send the link/)
      .waitFor()
    await tab.dialog
      .getByText('The family has not received the link yet')
      .waitFor({ state: 'detached' })
  })

  useCase(
    'ONB-03',
    'Fill in the admission form and upload documents as a family',
    async ({ openTab }) => {
      const { page, fits } = await openTab({ width: 390, height: 844 })
      await page.goto(local(page, shared.link))
      await page.getByText(/We sent a 6 digit code to the mobile number ending 0021/).waitFor()
      const code = (await page.locator('.onboard-copy').innerText()).match(/Demo code: (\d{6})/)[1]
      await page.getByLabel('Code').fill(code === '000000' ? '111111' : '000000')
      await page.getByRole('button', { name: 'Open the form' }).click()
      await page.getByRole('alert').filter({ hasText: 'not right' }).waitFor()
      await page.getByLabel('Code').fill(code)
      await page.getByRole('button', { name: 'Open the form' }).click()
      const form = page.getByRole('form', { name: 'Admission form' })
      await form.waitFor()
      // Prefilled from the lead.
      assert.equal(await form.getByLabel('Full name').first().inputValue(), student)
      assert.equal(await form.getByLabel('Home address').inputValue(), '12 Lake Road, Kochi')
      // A date of birth is typed with digits alone, or chosen by year, month and day.
      const born = form.getByLabel('Date of birth', { exact: true })
      await born.fill('')
      await born.pressSequentially('14092018')
      assert.equal(await born.inputValue(), '14/09/2018')
      await born.fill('')
      await page.getByRole('button', { name: 'Choose date of birth' }).click()
      const calendar = page.getByRole('dialog', { name: 'Date of birth calendar' })
      await calendar.getByRole('button', { name: '2018', exact: true }).click()
      await calendar.getByRole('button', { name: 'Sep', exact: true }).click()
      await fits('Date of birth calendar')
      await calendar.locator('[data-day="2018-09-14"] button').click()
      assert.equal(await born.inputValue(), '14/09/2018')
      // The mother is on the lead. The father's name is asked for, and "Not available" is an answer.
      const mother = form.getByLabel('Mother’s name', { exact: true })
      const father = form.getByLabel('Father’s name', { exact: true })
      assert.equal(await mother.inputValue(), 'Leela Menon')
      const parts = page.getByRole('navigation', { name: 'Parts of the form' })
      await parts.getByRole('button', { name: 'Parents', exact: true }).waitFor()
      await form.getByLabel('Father’s name is not available').check()
      assert.ok(await father.isDisabled())
      await parts.getByRole('button', { name: 'Parents, done' }).waitFor()
      await form.getByLabel('Father’s name is not available').uncheck()
      await father.fill('Hari Menon')
      await page.getByRole('button', { name: 'Save and finish later' }).click()
      await page.getByText('Saved. You can come back to this link later.').waitFor()
      // The parts at the top show what is done. A second contact appears only when it is wanted.
      await parts.getByRole('button', { name: 'Parents, done' }).waitFor()
      await parts.getByRole('button', { name: 'Documents', exact: true }).waitFor()
      await page.getByRole('button', { name: 'Add a second contact' }).click()
      const second = form.getByRole('combobox', { name: 'Second contact' })
      assert.equal(await second.innerText(), 'Father')
      // Typing means the form is no longer as it was saved.
      await form.getByLabel('Mobile').last().fill('9833300022')
      await page.getByText('Saved. You can come back').waitFor({ state: 'detached' })
      await page.getByRole('button', { name: 'Remove the second contact' }).click()
      await second.waitFor({ state: 'detached' })
      assert.ok(await page.getByRole('button', { name: 'Send to the school' }).isDisabled())
      await form
        .locator('input[type=file]')
        .first()
        .setInputFiles({
          name: 'renamed.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('not really a pdf'),
        })
      await page.getByRole('alert').filter({ hasText: 'contents must match' }).waitFor()
      await form
        .locator('input[type=file]')
        .first()
        .setInputFiles({
          name: 'birth-certificate.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.4\nBirth certificate of Kiara Menon\n%%EOF\n'),
        })
      await page.getByText('Uploaded', { exact: true }).waitFor()
      await parts.getByRole('button', { name: 'Documents, done' }).waitFor()
      await page.getByRole('button', { name: 'Send to the school' }).click()
      await page.getByRole('alert').filter({ hasText: 'Tick the box to continue.' }).waitFor()
      await form.getByRole('checkbox', { name: /^I confirm/ }).check()
      await parts.getByRole('button', { name: 'Confirm, done' }).waitFor()
      await fits('Onboarding form')
      await page.getByRole('button', { name: 'Send to the school' }).click()
      await page
        .getByText(/Checking|With the school/)
        .first()
        .waitFor({ timeout: 20_000 })
      assert.equal(await form.count(), 0)
    },
  )

  useCase('ONB-04', 'Review the checks and approve an admission', async ({ openTab }) => {
    const tab = await desk(openTab)
    const { page, dialog } = tab
    await page.getByRole('button', { name: 'Needs action', exact: true }).click()
    await caseButton(page).waitFor({ timeout: 30_000 })
    await caseButton(page).click()
    await dialog.getByText('birth-certificate.pdf · verified by the automatic check').waitFor()
    await dialog.getByText('1 of 1 required documents verified').waitFor()
    // Staff read the file beside the decision, without leaving the case.
    await tab.press('View Birth certificate')
    await dialog.getByTitle('Birth certificate of ' + student).waitFor()
    // Only the document scrolls, and the dialog keeps its place while staff decide.
    const viewer = page.locator('.modal:has(> .document-viewer)')
    const box = async () => {
      assert.ok(await viewer.evaluate((x) => x.scrollHeight <= x.clientHeight))
      return viewer.boundingBox()
    }
    const before = await box()
    assert.deepEqual(
      before,
      await page.locator('.modal:has(> .record-split)').boundingBox(),
      'the document covers the case',
    )
    await tab.press('Ask to fix')
    await dialog.getByLabel(/What should the family fix/).waitFor()
    assert.deepEqual(await box(), before)
    await tab.press('Back')
    await tab.press('Verify')
    await dialog.getByText('birth-certificate.pdf · verified by Ananya Rao').waitFor()
    await dialog
      .getByText(/Consistency: /)
      .first()
      .waitFor()
    await tab.choose(dialog, 'Next step', 'Approve this admission')
    await tab.press('Approve this admission')
    await dialog.getByText(/^Approved ·/).waitFor()
  })

  useCase('ONB-05', 'Pay the admission fee and receive the Student ID', async ({ openTab }) => {
    const { page } = await openTab()
    await enter(page)
    await page.getByRole('button', { name: /Pay ₹1,200 \(test\)/ }).waitFor({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Simulate a failed payment' }).click()
    // A fresh order is prepared for the next attempt.
    await page.getByRole('button', { name: /Pay ₹1,200 \(test\)/ }).waitFor({ timeout: 20_000 })
    await page.getByRole('button', { name: /Pay ₹1,200 \(test\)/ }).click()
    await page.getByRole('heading', { name: /^Welcome to/ }).waitFor({ timeout: 30_000 })
    const id = await page
      .getByRole('region', { name: 'Admission confirmed' })
      .locator('dd')
      .first()
      .innerText()
    assert.match(id, new RegExp(`^MGS-${year}-\\d{6}$`))
    shared.studentNumber = id
    await page.getByLabel('Digital ID card').getByText(student).waitFor()
  })

  useCase('ONB-06', 'Open the new sign-in details as a family', async ({ openTab }) => {
    const tab = await desk(openTab)
    await tab.page.getByRole('button', { name: 'Admitted', exact: true }).click()
    await tab.page.getByText(shared.studentNumber).waitFor()
    const link = await step(tab, 'Admitted', 'Send new sign-in details')
    const { page, press, alert, fits } = await openTab({ width: 390, height: 844 })
    await page.goto(local(page, link))
    const digits = page.getByLabel('Last four digits of your mobile number')
    await digits.fill('0000')
    await press('Show my sign-in details')
    await alert(/4 tries left/, page)
    await digits.fill('0021')
    await press('Show my sign-in details')
    await page.getByRole('heading', { name: 'Your sign-in is ready' }).waitFor()
    await fits('Sign-in details')
    const child = page.getByRole('region', { name: 'Sign-in for ' + student })
    const [login, password] = await child.locator('dd').allInnerTexts()
    assert.equal(login, shared.studentNumber.toLowerCase())
    // The link shows them once, and the password works at once.
    await page.reload()
    await alert(/no longer works/, page)
    const pupil = await openTab()
    await pupil.signIn(login, password)
    await pupil.page.getByRole('button', { name: 'Open Portal', exact: true }).waitFor()
    // The office finds the family's papers again from the student's record.
    const erp = await openTab()
    await erp.app('ERP')
    await erp.open('Students')
    await erp.button('Open student record for ' + student).press('Enter')
    await erp.dialog.getByRole('link', { name: 'Admission form and documents →' }).click()
    await erp.page.waitForURL('**/admissions/onboarding?case=*')
    await erp.dialog.getByText(student).first().waitFor({ timeout: 20_000 })
  })

  useCase('ONB-07', 'Record a fee paid at the office', async ({ openTab, call }) => {
    const name = 'Arjun Pillai'
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    const lead = randomUUID()
    const created = await call('enquiries', admin, {
      id: lead,
      student: name,
      guardian: 'Divya Pillai',
      source: 'Walk-in',
      phone: '9833300045',
      email: '',
      grade: 4,
      followUp: null,
      note: '',
      profile: {
        birthDate: '2018-03-21',
        previousSchool: '',
        academicYear: `${year}-${String((year + 1) % 100).padStart(2, '0')}`,
        relationship: 'Mother',
        alternatePhone: '',
        city: 'Kochi',
        address: '3 Canal Street, Kochi',
        temperature: 'Hot',
        campaign: '',
        interests: '',
      },
    })
    assert.equal(created.status, 201, JSON.stringify(created.data))
    const deal = await call('crm', admin, {
      action: 'deal',
      lead,
      stage: 'Won',
      title: 'Admission',
      amount: 120_000,
      due: `${year}-04-01`,
      probability: 100,
      reason: '',
    })
    assert.ok([200, 201].includes(deal.status), JSON.stringify(deal.data))
    const tab = await desk(openTab)
    const { page, dialog, press, choose, closed } = tab
    const open = async (view) => {
      await page.getByRole('button', { name: view, exact: true }).click()
      const button = page.getByRole('button', { name: 'Open onboarding of ' + name })
      await button.waitFor({ timeout: 30_000 })
      await button.click()
      await dialog.getByText(name).first().waitFor()
    }
    // The link is not sent on its own, so the case waits for a person.
    await open('Needs action')
    await press('Copy link')
    const link = new URL(await dialog.locator('.onboarding-link span').innerText())
    await press('Done')
    await closed()
    const family = (await openTab({ width: 390, height: 844 })).page
    await family.goto(local(family, link))
    await family.getByText(/We sent a 6 digit code/).waitFor()
    const code = (await family.locator('.onboard-copy').innerText()).match(/Demo code: (\d{6})/)[1]
    await family.getByLabel('Code').fill(code)
    await family.getByRole('button', { name: 'Open the form' }).click()
    const form = family.getByRole('form', { name: 'Admission form' })
    await form.getByLabel('Father’s name is not available').check()
    await form
      .locator('input[type=file]')
      .first()
      .setInputFiles({
        name: 'birth-certificate.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\nBirth certificate of Arjun Pillai\n%%EOF\n'),
      })
    await family.getByText('Uploaded', { exact: true }).waitFor()
    await form.getByRole('checkbox', { name: /^I confirm/ }).check()
    await family.getByRole('button', { name: 'Send to the school' }).click()
    // Every case is reviewed by staff, even when the checks pass.
    await open('Needs action')
    await dialog.getByText('birth-certificate.pdf · verified').waitFor({ timeout: 30_000 })
    await choose(dialog, 'Next step', 'Approve this admission')
    await press('Approve this admission')
    await dialog.getByText(/^Approved ·/).waitFor()
    await press('Done')
    await closed()
    // The family pays by UPI at the office; the accountant records it.
    await open('Payment due')
    await family.reload()
    await family.getByText(/or at the school office/).waitFor({ timeout: 20_000 })
    await choose(dialog, 'Next step', 'Record a payment received at the office')
    await choose(dialog, 'Paid by', 'UPI')
    assert.equal(await dialog.getByLabel('Amount in rupees').inputValue(), '1200')
    await dialog.getByLabel('Reference').fill('UPI-55120931')
    await press('Record a payment received at the office')
    await dialog.getByText(/₹1,200(\.00)? received at the office by UPI \(UPI-55120931\)/).waitFor()
    await press('Done')
    await closed()
    await open('Admitted')
    await dialog
      .getByText(new RegExp(`MGS-${year}-\\d{6}`))
      .first()
      .waitFor({ timeout: 30_000 })
    await dialog.getByText(/Office · UPI · Paid/).waitFor()
  })

  useCase(
    'ONB-08',
    'Win a walk-in family and fill in the form with them',
    async ({ openTab, call }) => {
      const name = 'Sara Thomas'
      const admin = (await call('demo', null, { school: 'maple' })).data.token
      const created = await call('enquiries', admin, {
        id: randomUUID(),
        student: name,
        guardian: 'Anil Thomas',
        source: 'Walk-in',
        phone: '9833300067',
        email: '',
        grade: 4,
        followUp: null,
        note: '',
        profile: {
          birthDate: '2018-07-30',
          previousSchool: '',
          academicYear: `${year}-${String((year + 1) % 100).padStart(2, '0')}`,
          relationship: 'Father',
          alternatePhone: '',
          city: 'Kochi',
          address: '9 Fort Road, Kochi',
          temperature: 'Hot',
          campaign: '',
          interests: '',
        },
      })
      assert.equal(created.status, 201, JSON.stringify(created.data))
      const tab = await openTab()
      const { page, dialog, press } = tab
      await tab.app('CRM')
      await tab.open('Leads')
      await page.getByText(name).first().click()
      // Winning is confirmed once, then makes a won deal and an admission case.
      await press('Win')
      await press('Mark as won')
      await press('Open admission case')
      await dialog.getByText(name).first().waitFor({ timeout: 20_000 })
      // The father is at the counter, so staff open the form with him instead of sending a link.
      const [form] = await Promise.all([
        page.context().waitForEvent('page'),
        press('Fill in with the family'),
      ])
      await form.waitForLoadState()
      const fields = form.getByRole('form', { name: 'Admission form' })
      await fields.waitFor({ timeout: 20_000 })
      assert.equal(await fields.getByLabel('Full name').first().inputValue(), name)
      await fields.getByLabel('Mother’s name', { exact: true }).fill('Reena Thomas')
      await fields
        .locator('input[type=file]')
        .first()
        .setInputFiles({
          name: 'birth-certificate.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.4\nBirth certificate of Sara Thomas\n%%EOF\n'),
        })
      await form.getByText('Uploaded', { exact: true }).waitFor()
      await fields.getByRole('checkbox', { name: /^I confirm/ }).check()
      await form.getByRole('button', { name: 'Send to the school' }).click()
      await form
        .getByText(/Checking|With the school|reviewing/)
        .first()
        .waitFor({ timeout: 20_000 })
      await dialog
        .getByText('Form opened by staff to fill in with the family at the office')
        .waitFor()
    },
  )
  useCase(
    'ONB-09',
    'Admit a walk-in family at the desk into the section staff choose',
    async ({ openTab, call }) => {
      const name = 'Dev Malhotra'
      const admin = (await call('demo', null, { school: 'maple' })).data.token
      // A section of Class 4 for each year the case could be for.
      for (const y of [year - 1, year]) {
        const made = await call('erp/sections', admin, {
          id: randomUUID(),
          grade: 4,
          year: y,
          name: 'WB',
          capacity: 30,
        })
        assert.equal(made.status, 201, JSON.stringify(made.data))
      }
      const tab = await desk(openTab)
      const { page, dialog, press, choose } = tab
      // No lead first: the family is at the desk, so staff open the case straight away.
      await press('Admit a walk-in')
      await dialog.getByLabel('Student name').fill(name)
      await choose(dialog, 'Class', 'Class 4')
      await nameParents(tab, dialog, { mother: 'Ritu Malhotra', father: 'Arun Malhotra' })
      await dialog.getByLabel('Mobile number').fill('98333')
      await press('Open admission case')
      await dialog.getByText('Enter a 10-digit mobile number that starts with').waitFor()
      await dialog.getByLabel('Mobile number').fill('9833300091')
      await press('Open admission case')
      await dialog.getByText(/opened at the desk/).waitFor({ timeout: 20_000 })
      await dialog.getByText(name).first().waitFor()
      // Staff choose the class section the student joins.
      await choose(dialog, 'Section the student joins', 'Section WB · 0 of 30 filled')
      await dialog.getByText('Section WB chosen for the student').waitFor({ timeout: 20_000 })
      // Then they fill in the form with the family, already named from the desk.
      const [form] = await Promise.all([
        page.context().waitForEvent('page'),
        press('Fill in with the family'),
      ])
      await form.waitForLoadState()
      const fields = form.getByRole('form', { name: 'Admission form' })
      await fields.waitFor({ timeout: 20_000 })
      assert.equal(await fields.getByLabel('Full name').first().inputValue(), name)
      await form.close()
      // The same family entered again opens the same case, not a second one.
      await page.keyboard.press('Escape')
      await tab.closed()
      await press('Admit a walk-in')
      await dialog.getByLabel('Student name').fill(name)
      await choose(dialog, 'Class', 'Class 4')
      await nameParents(tab, dialog, { mother: 'Ritu Malhotra', father: 'Arun Malhotra' })
      await dialog.getByLabel('Mobile number').fill('9833300091')
      await press('Open admission case')
      await page.getByText('This family already enquired').first().waitFor({ timeout: 20_000 })
    },
  )

  useCase(
    'ONB-10',
    'Close an admission, and open it again when the family returns',
    async ({ openTab }) => {
      const name = 'Reema Nanda'
      const tabs = [await desk(openTab), await desk(openTab)]
      const [one, two] = tabs
      await one.press('Admit a walk-in')
      await one.dialog.getByLabel('Student name').fill(name)
      await one.choose(one.dialog, 'Class', 'Class 6')
      await nameParents(one, one.dialog, { father: 'Harsh Nanda' })
      await one.dialog.getByLabel('Mobile number').fill('9833300101')
      await one.press('Open admission case')
      await one.dialog.getByText(/opened at the desk/).waitFor({ timeout: 20_000 })
      const step = async ({ dialog, choose, press }, option, reason) => {
        await choose(dialog, 'Next step', option)
        if (reason) await dialog.getByLabel('Reason, kept in the history').fill(reason)
        await press(option)
      }
      await step(one, 'Cancel this admission', 'Chose a school nearer home')
      await one.dialog.getByText('Chose a school nearer home').first().waitFor()
      // The lead is closed with the same reason, so nobody keeps calling the family.
      await two.open('Leads')
      await two.page.getByText(name).first().click()
      await two.page.locator('.lead-title').getByText('Lost', { exact: true }).waitFor()
      await two.page
        .locator('.lead-links')
        .getByText('Chose a school nearer home')
        .first()
        .waitFor()
      // The family comes back: the same case goes on.
      await step(one, 'Open this admission again')
      await one.dialog.getByText('Opened again').waitFor({ timeout: 20_000 })
      // The form was never sent, so stages after it are not offered.
      await one.choose(one.dialog, 'Next step', 'Move to another stage')
      await one.dialog.getByRole('combobox', { name: 'Stage', exact: true }).click()
      const stages = await one.page.getByRole('listbox').getByRole('option').allInnerTexts()
      assert.ok(stages.includes('Filling in'))
      for (const later of ['Checking', 'Needs review', 'Awaiting payment', 'Admitted'])
        assert.ok(!stages.includes(later), later)
      await one.page.keyboard.press('Escape')
      await two.press('Refresh data')
      await two.page.locator('.lead-title').getByText('Won', { exact: true }).waitFor()
      // The number was typed wrong. Correcting the lead corrects the case.
      await two.press('Edit lead')
      await two.dialog.getByLabel('Phone number').fill('9833300102')
      await two.press('Save changes')
      await two.closed()
      await one.dialog.getByText(/9833300102/).waitFor({ timeout: 20_000 })
      // The lead cannot be closed behind the back of the open case.
      await two.press('Edit lead')
      await two.choose(two.dialog, 'Stage', 'Lost')
      await two.dialog.getByLabel('Why was this lead lost?').fill('No answer')
      await two.press('Save changes')
      await two.alert('is open for this lead')
    },
  )

  useCase('ONB-14', 'Add a document the family handed to the school', async ({ openTab, call }) => {
    const name = 'Ira Bose'
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    const tab = await desk(openTab)
    const { page, dialog, press, choose } = tab
    await press('Admit a walk-in')
    await dialog.getByLabel('Student name').fill(name)
    await choose(dialog, 'Class', 'Class 11')
    await nameParents(tab, dialog, { mother: 'Mala Bose' })
    await dialog.getByLabel('Mobile number').fill('9833300141')
    await press('Open admission case')
    await dialog.getByText(/opened at the desk/).waitFor({ timeout: 20_000 })
    const pdf = (text) => ({
      name: text.toLowerCase().replaceAll(' ', '-') + '.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(`%PDF-1.4\n${text} of ${name}\n%%EOF\n`),
    })
    // Until the form is sent there is one place for documents, and the case says where.
    const documents = dialog.getByRole('region', { name: 'Documents' })
    await documents.getByText('Not added yet').waitFor()
    await documents.getByText(/Choose Fill in with the family, add the files there/).waitFor()
    assert.equal(await documents.getByRole('button').count(), 0)
    const [form] = await Promise.all([
      page.context().waitForEvent('page'),
      press('Fill in with the family'),
    ])
    const fields = form.getByRole('form', { name: 'Admission form' })
    await fields.waitFor({ timeout: 20_000 })
    await fields.locator('input[type=file]').first().setInputFiles(pdf('Birth certificate'))
    await form.getByText('Uploaded', { exact: true }).waitFor()
    await fields.getByLabel('Date of birth', { exact: true }).fill(`${year - 17}-02-11`)

    // The desk already said who the parents are.
    assert.equal(
      await fields.getByLabel('Mother’s name', { exact: true }).inputValue(),
      'Mala Bose',
    )
    assert.ok(await fields.getByLabel('Father’s name is not available').isChecked())
    await fields
      .getByLabel(/address/i)
      .first()
      .fill('3 Park Street, Kolkata')
    await fields.getByRole('checkbox', { name: /^I confirm/ }).check()
    await form.getByRole('button', { name: 'Send to the school' }).click()
    await dialog.getByText('Needs review').first().waitFor({ timeout: 30_000 })
    // The school asks for another document only now.
    const rule = await call('onboarding-settings/requirements', admin, {
      id: randomUUID(),
      name: 'Aadhaar card',
      description: '',
      mandatory: true,
      formats: ['pdf', 'jpg', 'png'],
      maxMegabytes: 2,
      needsExpiry: false,
      verification: 'Manual',
      year: null,
      grades: [11],
      admissionType: null,
      position: 5,
      active: true,
      version: 0,
    })
    assert.ok([200, 201].includes(rule.status), JSON.stringify(rule.data))
    await dialog.getByText('Missing: Aadhaar card').waitFor({ timeout: 20_000 })
    await dialog.getByText(/Add Aadhaar card, or ask the family/).waitFor()
    await press('send the form back to them')
    await dialog.getByLabel('Message to the family').waitFor()
    const file = documents.getByLabel('File for Aadhaar card', { exact: true })
    await file.setInputFiles({ ...pdf('Aadhaar'), buffer: Buffer.from('not a pdf') })
    await documents.getByRole('alert').filter({ hasText: 'contents must match' }).waitFor()
    await file.setInputFiles(pdf('Aadhaar'))
    await documents.getByText('Waiting for verification').waitFor()
    await dialog.getByText('Every required document is present.').waitFor()
    await press('Check Aadhaar card')
    await press('Verify')
    await documents.getByText(/aadhaar\.pdf · verified by/).waitFor()
    await documents.getByText('2 of 2 required documents verified').waitFor()
    await dialog.getByText(/No admission fee is set for this class\. Set one up/).waitFor()
    // The address names this child, so a reload opens the same case and closing it clears the address.
    const here = new URL(page.url()).searchParams.get('case')
    assert.ok(here)
    await page.reload()
    await dialog.getByRole('heading', { name, exact: true }).waitFor()
    await dialog.getByRole('button', { name: 'Done' }).click()
    await tab.closed()
    assert.equal(new URL(page.url()).search, '')
    await page.getByRole('button', { name: 'All', exact: true }).click()
    await page.getByRole('button', { name: 'Open onboarding of Dev Malhotra' }).click()
    await dialog.getByRole('heading', { name: 'Dev Malhotra' }).waitFor()
    assert.notEqual(new URL(page.url()).searchParams.get('case'), here)
    await page.goBack()
    await tab.closed()
    await page.getByRole('button', { name: 'Open onboarding of ' + name }).click()
    await dialog.getByRole('heading', { name, exact: true }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('case'), here)
    // Approving takes the buttons away at once, and the case goes on by itself.
    await choose(dialog, 'Next step', 'Approve this admission')
    const approve = dialog.getByRole('button', { name: 'Approve this admission' })
    // The class has no admission fee. Staff set one up or say that none is asked for.
    const noFee = dialog.getByRole('group', { name: 'No admission fee' })
    assert.ok(await approve.isDisabled())
    const link = noFee.getByRole('link', { name: 'Set up the admission fee' })
    const erp = await openTab()
    await erp.page.goto(new URL(await link.getAttribute('href'), page.url()).href)
    await erp.dialog.getByRole('heading', { name: 'New fee plan' }).waitFor()
    assert.equal(await erp.dialog.getByLabel('Plan name').inputValue(), 'Admission fee')
    await erp.dialog
      .getByRole('combobox', { name: 'Class', exact: true })
      .getByText('Class 11')
      .waitFor()
    await erp.dialog.getByRole('button', { name: 'Cancel' }).click()
    await erp.closed()
    assert.equal(new URL(erp.page.url()).search, '')
    await noFee.getByLabel('Admit without an admission fee').check()
    await approve.click()
    await approve.waitFor({ state: 'detached' })
    await dialog.getByText('Admitted', { exact: true }).first().waitFor({ timeout: 30_000 })
    await dialog.getByRole('list', { name: 'Progress' }).getByText('Not charged').waitFor()
    await dialog.getByText(/^Approved without an admission fee/).waitFor()
    // Its deal says so too, instead of an amount of zero.
    await page.goto(new URL('/crm/deals', page.url()).href)
    const deal = page.getByRole('article').filter({ hasText: name })
    await deal.getByText('No fee asked at admission').waitFor()
  })
}
