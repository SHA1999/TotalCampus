import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { nameParents } from './data.mjs'

const ravi = {
  guardian: 'Ravi Nandan',
  email: 'ravi.nandan@example.org',
  student: 'Asha Nandan',
  phone: '9845011122',
}
const email = `Dear Admissions Team,

I am writing to enquire about admission availability for Class 5 at your school. I would like to know whether admissions are currently open for Class 5 for the upcoming academic year.

Kindly share the admission process, eligibility criteria, required documents, fee structure, and any other relevant details. I would appreciate your guidance regarding the next steps.

Best regards,
Ravi Nandan`
const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const pdf = (text) => Buffer.from('%PDF-1.4\n' + text + '\n%%EOF\n')

// From a parent's first email to a student, with one reply, one form and one payment.
export default function enquiryUseCases(useCase) {
  let year
  useCase('ENQ-01', 'Write the school’s answers to common questions', async ({ openTab, call }) => {
    const { token } = (await call('demo', null, { school: 'maple' })).data
    const ok = async (path, body) => {
      const r = await call(path, token, body)
      assert.ok(r.status < 300, JSON.stringify(r.data))
      return r.data
    }
    // Class 5 is open for applications and has its fees.
    const { settings } = await ok('applications')
    year = settings.year
    await ok('admission-settings', {
      open: true,
      year,
      grades: [...new Set([...settings.grades, 5, 7])].sort((x, y) => x - y),
      fee: settings.fee,
      instructions: settings.instructions,
      version: settings.version,
    })
    for (const [name, items] of [
      ['Annual fees ' + year, [['Tuition', 6_000_000], ['Annual charges', 2_000_000]]], // prettier-ignore
      ['Admission ' + year, [['Admission fee', 2_500_000]]],
    ])
      await ok('erp/fee-plans', {
        id: randomUUID(),
        year,
        grade: 5,
        name,
        items: items.map(([item, amount]) => ({ name: item, account: '4000', amount })),
      })

    const { page, dialog, app, open, press, closed, alert } = await openTab()
    await app('CRM')
    await open('CRM settings')
    await page.locator('.tabs').getByRole('button', { name: 'Answers', exact: true }).click()
    const list = page.getByRole('region', { name: 'Answers to enquiries' })
    const row = (topic) => list.locator('.entry').filter({ hasText: topic })
    await row('Fee quotation')
      .getByText(/^No fee plan for .*Class 7/)
      .waitFor()
    await row('Admission process').getByRole('button', { name: 'Write answer' }).click()
    assert.equal(
      await dialog.getByRole('combobox', { name: 'Topic' }).inputValue(),
      'Admission process',
    )
    await press('Save answer')
    await alert('What the family reads is required.')
    await dialog
      .getByLabel('What the family reads')
      .fill(
        '1. Fill in the online application.\n2. Visit the school for a short interaction with your child.\n3. Pay the admission fee.',
      )
    await press('Save answer')
    await closed()
    await press('New answer')
    await dialog.getByRole('combobox', { name: 'Topic' }).fill('Eligibility')
    await dialog
      .getByLabel('What the family reads')
      .fill(`Children who are 10 years old by 1 June ${year} and have passed Class 4.`)
    await dialog.getByLabel('Class 5', { exact: true }).check()
    await press('Save answer')
    await closed()
    await row('Eligibility').getByText('Class 5', { exact: true }).waitFor()
    // One answer for a class. A second one would leave it to chance which the family reads.
    await press('New answer')
    await dialog.getByRole('combobox', { name: 'Topic' }).fill('eligibility')
    await dialog.getByLabel('What the family reads').fill('Another answer.')
    await dialog.getByLabel('Class 5', { exact: true }).check()
    await press('Save answer')
    await alert('already has an answer for one of these classes')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await closed()
  })

  let link
  useCase(
    'ENQ-02',
    'Answer an email with everything it asks and a fee quotation',
    async ({ openTab, call }) => {
      const { token } = (await call('demo', null, { school: 'maple' })).data
      const lead = randomUUID()
      const saved = await call('enquiries', token, {
        id: lead,
        student: 'Name not given',
        guardian: ravi.guardian,
        source: 'Website',
        phone: '',
        email: ravi.email,
        grade: 5,
        followUp: null,
        note: '',
      })
      assert.equal(saved.status, 201, JSON.stringify(saved.data))
      const received = await call('crm', token, {
        action: 'interact',
        id: randomUUID(),
        lead,
        channel: 'Email',
        direction: 'Inbound',
        provider: 'Gmail',
        subject: 'Admission Enquiry for Class 5',
        body: email,
        record: false,
        live: false,
      })
      assert.ok(received.status < 300, JSON.stringify(received.data))

      const tab = await openTab()
      const { page, dialog, press, choose, closed, see } = tab
      await page.goto(new URL('/admissions?lead=' + lead, page.url()).href)
      await see('Ravi asks about 5 things for Class 5')
      const strip = page.getByRole('region', { name: 'What the email asks' })
      assert.deepEqual(await strip.getByRole('listitem').allTextContents(), [
        'Open for admission',
        'Process',
        'Eligibility',
        'Documents',
        'Fees',
      ])
      await see('Add the child’s name')
      await press('Prepare reply')
      const mail = dialog.frameLocator('iframe')
      await mail.getByText('Dear Ravi Nandan,').waitFor()
      await mail.getByText('Fees for Class 5').waitFor()
      for (const topic of ['Open for admission', 'Admission process', 'Documents', 'Fee quotation'])
        assert.ok(await dialog.getByRole('checkbox', { name: topic }).isChecked(), topic)
      // Money off needs a reason, and the total follows at once.
      const quotation = dialog.getByRole('region', { name: 'Quotation' })
      await quotation.getByLabel('Concession (₹)').fill('5000')
      await press('Send reply')
      await tab.alert('Reason for the concession is required.')
      await quotation.getByLabel('Reason for the concession').fill('Early admission')
      await quotation.getByText('₹1,00,000').waitFor()
      await mail.getByText('−₹5,000').waitFor()
      await mail.getByRole('link', { name: 'Start the application' }).waitFor()
      // The words can be changed for this family only.
      await press('Edit the wording')
      assert.equal(
        await dialog.getByLabel('Subject').inputValue(),
        'Re: Admission Enquiry for Class 5',
      )
      await dialog
        .getByLabel('Opening')
        .fill('Thank you for thinking of us for your child. Admissions to Class 5 are open.')
      await press('Show the email')
      await mail.getByText('Thank you for thinking of us for your child.').waitFor()
      // Class 7 has no fee plan, so it cannot be quoted.
      await choose(dialog, 'Class', 'Class 7')
      await dialog.getByText(/^No fee plan for .*Class 7/).waitFor()
      assert.ok(await dialog.getByRole('checkbox', { name: 'Fee quotation' }).isDisabled())
      await choose(dialog, 'Class', 'Class 5')
      await mail.getByText('Fees for Class 5').waitFor()
      // Some browsers show the file in the new tab and others download it, so the file itself is checked.
      const [file, made] = await Promise.all([
        page.context().waitForEvent('page'),
        page.waitForResponse(
          (r) =>
            r.url().endsWith('/crm/replies/preview') && r.request().postDataJSON()?.pdf === true,
        ),
        press('Open the PDF'),
      ])
      const { pdf } = await made.json()
      assert.match(Buffer.from(pdf, 'base64').toString('latin1'), /^%PDF-/)
      await file.close()
      await press('Send reply')
      await closed()
      await strip.waitFor({ state: 'detached' })
      const bubble = page
        .locator('.bubble.Outbound')
        .filter({ hasText: 'Total for the first year' })
      await bubble.getByText('Not opened yet').waitFor()
      await page.getByText(/^Fee quotation Class 5.*\.pdf$/).waitFor()
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
      await bubble.getByRole('button', { name: 'Copy application link' }).click()
      await bubble.getByRole('button', { name: 'Link copied' }).waitFor()
      link = await page.evaluate(() => navigator.clipboard.readText())
      assert.match(link, /\/apply\/maple\/start\?t=/)
      await tab.phone('The lead with a reply')
      await tab.press('Send quotation')
      await dialog.getByRole('region', { name: 'Quotation' }).waitFor()
      assert.ok(!(await dialog.getByRole('checkbox', { name: 'Documents' }).isChecked()))
      await mail.getByText('Fees for Class 5').waitFor()
      await tab.phone('The reply')
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await closed()
    },
  )

  useCase(
    'ENQ-03',
    'Apply from the email, with one form, one check and one payment',
    async ({ openTab }) => {
      const address = new URL(link)
      const parent = await openTab()
      const { page } = parent
      const here = (url) => new URL(url.pathname + url.search + url.hash, page.url()).href
      await page.goto(here(address))
      await page.getByRole('heading', { name: /^Apply for Class 5/ }).waitFor()
      await parent.press('Continue')
      await parent.alert('Child’s name is required.', page)
      await page.getByLabel('Child’s name').fill(ravi.student)
      await page.getByLabel('Your mobile number').fill(ravi.phone)
      await parent.press('Continue')
      await page.waitForURL(/\/apply\/maple\/onboard/)
      // No code is asked, because the link came to the family's own mailbox.
      await page.getByLabel('Date of birth').first().waitFor()

      const staff = await openTab()
      await staff.app('CRM')
      await staff.page.goto(new URL('/admissions', staff.page.url()).href)
      await staff.page.getByLabel('Search', { exact: true }).fill(ravi.student)
      await staff.settled()
      await staff.page.getByText(ravi.student).first().click()
      await staff.page.getByText(/^The family is applying online/).waitFor()
      assert.equal(await staff.page.getByRole('button', { name: 'Win', exact: true }).count(), 0)
      await staff.page.getByText(/^Opened by the family/).waitFor()

      const form = page.getByRole('form', { name: 'Admission form' })
      await form.getByLabel('Date of birth', { exact: true }).fill(`14/09/${year - 10}`)
      await nameParents(parent, form, { mother: 'Usha Nandan', father: ravi.guardian })
      await form.getByLabel('Home address').fill('8 Lake Road, Pune')
      const files = form.locator('input[type=file]')
      for (let n = 0; n < (await files.count()); n++) {
        await files.nth(n).setInputFiles({
          name: `document-${n + 1}.pdf`,
          mimeType: 'application/pdf',
          buffer: pdf('Document of Asha Nandan'),
        })
        await page.getByText('Uploaded', { exact: true }).nth(n).waitFor()
      }
      await form.getByRole('checkbox', { name: /^I confirm/ }).check()
      await parent.press('Send to the school')
      await page
        .getByText(/Checking|With the school/)
        .first()
        .waitFor({ timeout: 20_000 })

      // Sending the form makes the lead Applied. It is won when staff approve the case.
      await staff.press('Refresh data')
      await staff.page.locator('.lead-title').getByText('Applied', { exact: true }).waitFor()
      await staff.press('Open admission case')
      const { dialog } = staff
      await dialog.getByRole('heading', { name: ravi.student }).waitFor()
      await staff.choose(dialog, 'Next step', 'Approve this admission')
      await staff.press('Approve this admission')
      await dialog.getByText(/^Approved ·/).waitFor()

      // The family accepts by paying. The quoted concession is off already, and nothing else is asked.
      const pay = page.getByRole('button', { name: /Pay ₹20,000 \(test\)/ })
      await pay.waitFor({ timeout: 30_000 })
      await pay.click()
      await page.getByRole('heading', { name: /^Welcome to/ }).waitFor({ timeout: 30_000 })
      await staff.page.goto(new URL('/admissions', staff.page.url()).href)
      await staff.page.getByLabel('Search', { exact: true }).fill(ravi.student)
      await staff.settled()
      await staff.row(ravi.student).getByText('Admitted').waitFor()
    },
  )
}
