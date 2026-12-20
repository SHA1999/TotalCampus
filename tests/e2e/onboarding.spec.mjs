import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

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
  await tab.open('Onboarding')
  return tab
}
const caseButton = (page) => page.getByRole('button', { name: 'Open onboarding of ' + student })
// Opens the case, picks a step and runs it. Returns the link the step copied, if any.
async function step(tab, view, name) {
  const { page, dialog, choose, press } = tab
  await page.getByRole('button', { name: view, exact: true }).click()
  await caseButton(page).click()
  await dialog.getByText(student).first().waitFor()
  await choose(dialog, 'Next step', name)
  await press(name)
  const link = dialog.locator('.onboarding-link span')
  if (/link/.test(name)) {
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
      await dialog.getByText('Staff review every case').click()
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
      assert.ok(await page.getByText('Pending documents').isVisible())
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
    await page.getByRole('button', { name: 'With family', exact: true }).click()
    await caseButton(page).waitFor({ timeout: 20_000 })
    shared.link = await step(tab, 'With family', 'Copy the family’s link')
    assert.match(shared.link.pathname, /^\/apply\/maple\/onboard$/)
    await tab.dialog.getByText(/Case ADM-\d{4}-\d{6} created and the link sent/).waitFor()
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
      await form.getByLabel('Relationship').first().fill('Mother')
      await page.getByRole('button', { name: 'Save and finish later' }).click()
      await page.getByText('Saved. You can come back to this link later.').waitFor()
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
      await page.getByText('birth-certificate.pdf · Submitted').waitFor()
      await form.getByRole('checkbox').check()
      await fits('Onboarding form')
      await page.getByRole('button', { name: 'Send to the school' }).click()
      await page
        .getByText(/Checking|Needs review/)
        .first()
        .waitFor({ timeout: 20_000 })
      assert.equal(await form.count(), 0)
    },
  )

  useCase('ONB-04', 'Review the checks and approve an admission', async ({ openTab }) => {
    const tab = await desk(openTab)
    const { page, dialog } = tab
    await page.getByRole('button', { name: 'Needs a person', exact: true }).click()
    await caseButton(page).waitFor({ timeout: 30_000 })
    await caseButton(page).click()
    await dialog.getByText('birth-certificate.pdf · Verified').waitFor()
    await dialog
      .getByText(/Consistency: /)
      .first()
      .waitFor()
    await tab.choose(dialog, 'Next step', 'Approve and ask for the fee')
    await tab.press('Approve and ask for the fee')
    await dialog.getByText(/^Approved/).waitFor()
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

  useCase('ONB-06', 'Activate the new student’s sign-in', async ({ openTab }) => {
    const tab = await desk(openTab)
    await tab.page.getByRole('button', { name: 'Admitted', exact: true }).click()
    await tab.page.getByText(shared.studentNumber).waitFor()
    const link = await step(tab, 'Admitted', 'Copy the student’s activation link')
    const { page } = await openTab()
    await page.goto(local(page, link))
    await page.getByLabel('New password').fill('kiara-first-pass')
    await page.getByLabel('Type it again').fill('kiara-first-pass')
    await page.getByRole('button', { name: 'Activate' }).click()
    await page.getByText(shared.studentNumber.toLowerCase()).waitFor()
    await page.getByRole('button', { name: 'Activate' }).waitFor({ state: 'detached' })
  })
}
