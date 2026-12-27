import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { lead, portrait } from './data.mjs'

// Opens CRM on one section as the Maple Grove administrator.
async function crm(openTab, section, options) {
  const tab = await openTab(options)
  await tab.app('CRM')
  await tab.open(section)
  return tab
}
const today = () =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata' }).format(new Date())
const label = (dialog, name) => dialog.getByLabel(name, { exact: true })

export default function crmUseCases(useCase) {
  useCase('CRM-01', 'Capture a new admission enquiry', async ({ openTab }) => {
    const { page, dialog, press, button, choose, alert, row } = await crm(openTab, 'Leads')
    await press('New lead')
    await dialog.getByLabel('Student name').fill(lead.student)
    await dialog.getByLabel('Guardian name').fill(lead.guardian)
    await dialog.getByLabel('Guardian email').fill(lead.email)
    await dialog.getByLabel('Previous school').fill(lead.school)
    await choose(dialog, 'Class', 'Class 5')
    await press('Add lead')
    await alert('Source is required.')
    await choose(dialog, 'Source', 'Website')
    const followUp = dialog.getByLabel('Follow-up date', { exact: true })
    await followUp.fill('31/02/2030')
    await press('Add lead')
    await alert('')
    await followUp.fill('2030-05-06')
    await press('Choose follow-up date')
    const calendar = page.getByRole('dialog', { name: 'Follow-up date calendar' })
    await calendar.locator('[data-day="2030-05-07"] button').click()
    assert.equal(await followUp.inputValue(), '07/05/2030')
    await press('Add lead')
    await row(lead.student).waitFor()
    assert.equal(await button('Add lead').count(), 0)
  })

  useCase(
    'CRM-02',
    'Find enquiries with search, filters, pages and the board',
    async ({ openTab }) => {
      const { page, press, choose, row, settled } = await crm(openTab, 'Leads')
      await page.getByText(/Showing 1–8 of \d+/).waitFor()
      await press('Next page')
      await page.getByText(/Showing 9–16 of \d+/).waitFor()
      await press('Previous page')
      await choose(page, 'Filter stage', 'Admitted')
      const admitted = await page.locator('tbody tr').count()
      assert.ok(admitted > 0)
      assert.equal(await page.locator('tbody tr').filter({ hasNotText: 'Admitted' }).count(), 0)
      await choose(page, 'Filter stage', 'All stages')
      await choose(page, 'Filter class', 'Class 5')
      await row(lead.student).waitFor()
      await page.getByLabel('Search', { exact: true }).fill('Fernandes')
      await settled()
      assert.equal(await page.locator('tbody tr').count(), 1)
      await press('Board view')
      await page.locator('.lane').first().waitFor()
      await page.locator('.lane').getByText(lead.student).waitFor()
      await press('List view')
    },
  )

  useCase('CRM-03', 'Follow up an enquiry with a note and a new stage', async ({ openTab }) => {
    const { page, dialog, press, choose, closed, see, row } = await crm(openTab, 'Follow-ups')
    await page.getByLabel('Search', { exact: true }).fill(lead.student)
    await page.getByText(lead.student).click()
    await page.getByRole('heading', { name: lead.student }).waitFor()
    await press('Note')
    await page.getByLabel('Message', { exact: true }).fill('Called, visit on Saturday')
    await press('Save note')
    await see('Called, visit on Saturday')
    await press('Edit lead')
    assert.equal(await page.getByLabel('Previous school').inputValue(), lead.school)
    await dialog.getByLabel('Guardian email').fill(lead.updatedEmail)
    await dialog.getByLabel('Phone number').fill('+91 90000 00011')
    await choose(dialog, 'Stage', 'Contacted')
    await press('Save changes')
    await closed()
    await see(lead.updatedEmail)
    await press('← Back to Follow-ups')
    await page.getByRole('heading', { name: 'Follow-ups', exact: true }).waitFor()
    await page
      .locator('aside nav button')
      .filter({ hasText: /^Leads/ })
      .click()
    await row(lead.student).getByText('Contacted').waitFor()
  })

  useCase('CRM-04', 'Win an enquiry to open its admission case', async ({ openTab, seed }) => {
    const { page, dialog, press } = await crm(openTab, 'Leads')
    await page.getByText(lead.student).click()
    const id = new URL(page.url()).searchParams.get('lead')
    // Edit lead no longer offers Admitted: the admission case creates the student.
    await press('Win')
    await press('Mark as won')
    await page.getByText(/^Won\. The admission case/).waitFor()
    // The lead reads as won while its case makes the student.
    await page.locator('.lead-title').getByText('Won', { exact: true }).waitFor()
    await press('Open admission case')
    await dialog.getByText(lead.student).first().waitFor({ timeout: 20_000 })
    await dialog
      .getByText(/ADM-\d{4}-\d{6}/)
      .first()
      .waitFor()
    // The STU, FIN and later use cases work with this student. The ONB use cases walk a case
    // to the end; here a fixture stands in for that.
    await seed(id)
  })

  useCase(
    'CRM-05',
    'Add a custom contact field, an assignment rule and a stage automation',
    async ({ openTab }) => {
      const { page, dialog, press, choose, closed } = await crm(openTab, 'CRM settings')
      await press('Fields')
      await press('New field')
      await label(dialog, 'Contact field label').fill('Sibling in school')
      await press('Save custom field')
      await closed()
      await page
        .getByText(/Sibling in school/)
        .first()
        .waitFor()
      await press('Rules')
      await press('New rule')
      await label(dialog, 'Rule name').fill('Walk-in rota')
      await dialog.getByRole('checkbox', { name: 'Walk-in' }).click()
      await dialog.getByRole('checkbox', { name: 'Maya Roy' }).click()
      await choose(dialog, 'Method', 'Load balanced')
      await press('Save assignment rule')
      await closed()
      await page.getByText('Walk-in rota').first().waitFor()
      await choose(page, 'Test source', 'Walk-in')
      await page.getByText(/matches “Walk-in rota” and goes to Maya Roy/).waitFor()
      await press('Automation')
      await press('New automation')
      await label(dialog, 'Automatic task title').fill('Arrange visit')
      await press('Save stage automation')
      await closed()
      await page
        .getByText(/Arrange visit/)
        .first()
        .waitFor()
    },
  )

  useCase('CRM-06', 'Keep an organisation and a contact up to date', async ({ openTab }) => {
    const { page, dialog, press, choose, closed, see } = await crm(openTab, 'Contacts')
    await press('Organisations')
    await press('New organisation')
    await label(dialog, 'Organisation name').fill('Alumni network')
    await press('Save organisation')
    await closed()
    await see('Alumni network')
    await press('People')
    await page.getByLabel('Search CRM').fill('Aarav Sharma')
    await press('Edit')
    await label(dialog, 'Email address').fill('guardian@example.org')
    await label(dialog, 'Sibling in school').fill('No')
    await choose(dialog, 'Organisation', 'Alumni network')
    await label(dialog, 'Guardian opted in to WhatsApp').check()
    await label(dialog, 'Guardian consented to call recording').check()
    await press('Save contact')
    await closed()
    await see('guardian@example.org')
  })

  useCase('CRM-07', 'Email a guardian from a template', async ({ openTab }) => {
    const { page, press, choose, see } = await crm(openTab, 'Contacts')
    await page.getByLabel('Search CRM').fill('Aarav Sharma')
    await press('Message Ravi Sharma')
    await choose(page, 'Message template', 'Visit invitation')
    await press('Send demo')
    await see('Hello Ravi Sharma, when would you like to visit our campus with Aarav Sharma?')
  })

  useCase('CRM-08', 'Hold a WhatsApp conversation with a guardian', async ({ openTab }) => {
    const { page, press } = await crm(openTab, 'Contacts')
    await page.getByLabel('Search CRM').fill('Aarav Sharma')
    await press('Message Ravi Sharma')
    await press('WhatsApp')
    const message = page.getByLabel('Message', { exact: true })
    await page.getByLabel('Simulate incoming').check()
    await message.fill('Could we come in this Saturday?')
    await press('Receive demo')
    await page.locator('.bubble.Inbound').getByText('Could we come in this Saturday?').waitFor()
    await page.getByLabel('Simulate incoming').uncheck()
    await message.fill('Yes, the campus tour is at 10 am.')
    await press('Send demo')
    await page.locator('.bubble.Outbound').getByText('Yes, the campus tour is at 10 am.').waitFor()
  })

  useCase('CRM-09', 'Add notes and files to a conversation in the inbox', async ({ openTab }) => {
    const { page, press, confirm, see } = await crm(openTab, 'Inbox')
    const message = page.getByLabel('Message', { exact: true })
    await press('Note')
    await message.fill('Meet at reception.')
    await press('Activity')
    await message.waitFor({ state: 'hidden' })
    await press('Note')
    assert.equal(await message.inputValue(), 'Meet at reception.')
    await press('Save note')
    await page.locator('.bubble.Note').getByText('Meet at reception.').waitFor()
    await page.getByLabel('Attachment file').setInputFiles({
      name: 'visit.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Reception'),
    })
    await see('visit.txt')
    await page.getByRole('button', { name: 'Delete file', exact: true }).first().click()
    await confirm.waitFor()
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await confirm.waitFor({ state: 'hidden' })
    await see('visit.txt')
  })

  useCase('CRM-10', 'Make, record and answer demo calls', async ({ openTab }) => {
    const { page, press, closed, see, open } = await crm(openTab, 'Inbox')
    await press('Call')
    await page.getByLabel('Record call').check()
    await press('Start demo call')
    await press('End call')
    await closed()
    await see('demo-tone.wav')
    await press('demo-tone.wav')
    await page.waitForFunction(() => document.querySelector('audio')?.readyState >= 2)
    await page.getByLabel('Simulate incoming').check()
    await press('Simulate call')
    await press('Answer')
    await press('End call')
    await closed()
    await open('Calls')
    await see('demo-tone.wav')
  })

  useCase('CRM-11', 'Plan, complete and reopen a task', async ({ openTab }) => {
    const { page, dialog, press, choose, closed, see } = await crm(openTab, 'Tasks')
    await press('New task')
    await choose(dialog, 'Lead')
    await label(dialog, 'Task title').fill('Call about transport')
    await press('Save task')
    await closed()
    await press('Mark as completed · Call about transport')
    await see('Task marked as completed')
    await press('Completed')
    await see('Call about transport')
    await press('Reopen · Call about transport')
    await see('Task reopened')
    await press('Open')
    await see('Call about transport')
    // A task whose date has passed stands out.
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
    await label(dialog, 'Due date').fill('01/05/2026')
    await press('Save task')
    await closed()
    await page.locator('.entry.behind').getByText('Call about transport').waitFor()
    await press('Overdue')
    await page.locator('.entry.behind').getByText('Call about transport').waitFor()
  })

  useCase(
    'CRM-12',
    'Turn an enquiry into a deal and open its admission case when won',
    async ({ openTab }) => {
      const { page, dialog, press, button, choose, closed, open, see } = await crm(openTab, 'Leads')
      await page.getByText('Aarav Sharma').click()
      await press('Convert to deal')
      await label(dialog, 'Deal name').fill('Class 4 enrolment')
      await label(dialog, 'Value (₹)').fill('45000')
      await press('Save deal')
      await closed()
      // The lead loads again after the dialog closes.
      await button('Convert to deal').waitFor({ state: 'detached' })
      await open('Deals')
      await page
        .locator('article')
        .filter({ hasText: 'Class 4 enrolment' })
        .getByRole('button', { name: 'Edit deal' })
        .click()
      await choose(dialog, 'Deal stage', 'Won')
      await press('Save deal')
      await closed()
      // The won deal opens Aarav's admission case.
      await page
        .locator('article')
        .filter({ hasText: 'Class 4 enrolment' })
        .getByText('Open admission case →')
        .click()
      await page.waitForURL('**/admissions/onboarding?case=*')
      await dialog.getByText('Aarav Sharma').first().waitFor({ timeout: 20_000 })
      await dialog
        .getByText(/ADM-\d{4}-\d{6}/)
        .first()
        .waitFor()
    },
  )

  useCase('CRM-13', 'Review admissions reports and export them', async ({ openTab }) => {
    const { page, press, see, choose } = await crm(openTab, 'Reports')
    await see('₹45,000')
    await page.getByRole('region', { name: 'Admissions funnel' }).getByText('Enquired').waitFor()
    await choose(page, 'Counsellor', 'Ananya Rao')
    await choose(page, 'Report period', 'Last 30 days')
    await see('To see ad costs, choose All time and All counsellors.')
    await choose(page, 'Counsellor', 'All counsellors')
    await choose(page, 'Report period', 'All time')
    const download = page.waitForEvent('download')
    await press('Export CSV')
    const file = await download
    assert.match(file.suggestedFilename(), /admissions\.csv$/)
    const text = readFileSync(await file.path(), 'utf8')
    assert.match(text, /"Student","Guardian","Source","Stage"/)
    assert.match(text, new RegExp(lead.student))
  })

  useCase(
    'CRM-14',
    'Share new enquiries across counsellors and cover someone who is away',
    async ({ openTab }) => {
      const { page, dialog, press, choose, closed, see } = await crm(openTab, 'CRM settings')
      await press('Rules')
      await see('Team availability')
      const maya = page
        .locator('.entry')
        .filter({ hasText: 'Maya Roy' })
        .filter({ hasText: 'open leads' })
      await maya.getByRole('button', { name: 'Set away' }).click()
      await press('Save away dates')
      await closed()
      await maya.getByText(/Away until/).waitFor()
      await choose(page, 'Test source', 'Walk-in')
      await page.getByText(/goes to the school administrator/).waitFor()
      await press('Edit')
      await choose(dialog, 'Backup owner', 'Ananya Rao')
      await press('Save assignment rule')
      await closed()
      await page.getByText(/backup owner/).waitFor()
      await maya.getByRole('button', { name: 'Mark available' }).click()
      await maya.getByText('Available').waitFor()
    },
  )

  useCase('CRM-15', 'Close a lead as lost and give it a new owner', async ({ openTab }) => {
    const { page, dialog, press, choose, closed } = await crm(openTab, 'Leads')
    await press('New lead')
    await dialog.getByLabel('Student name').fill('Kavya Iyer')
    await dialog.getByLabel('Guardian name').fill('Sunil Iyer')
    await dialog.getByLabel('Phone number').fill('9876500011')
    await choose(dialog, 'Class', 'Class 2')
    await choose(dialog, 'Source', 'Walk-in')
    await press('Add lead')
    await closed()
    await page.getByText('Kavya Iyer').click()
    await page.locator('.lead-links').getByText('Maya Roy').first().waitFor()
    await page.getByText(/rule “Walk-in rota”/).waitFor()
    await press('Change owner')
    await choose(dialog, 'Assigned to', 'Ananya Rao')
    await dialog.getByLabel('Reason (optional)').fill('Family asked for the office')
    await press('Save owner')
    await closed()
    await page.getByText(/manual · Family asked for the office/).waitFor()
    await press('Edit lead')
    await choose(dialog, 'Stage', 'Lost')
    await dialog.getByLabel('Why was this lead lost?').fill('Moved to another city')
    await press('Save changes')
    await closed()
    await page.locator('.lead-title').getByText('Lost').waitFor()
    await page.getByText('Moved to another city').waitFor()
  })

  useCase('CRM-16', 'Merge a lead that was entered twice', async ({ openTab }) => {
    const { page, dialog, press, choose, closed, open, alert } = await crm(openTab, 'Leads')
    const add = async () => {
      await press('New lead')
      await dialog.getByLabel('Student name').fill('Ishaan Menon')
      await dialog.getByLabel('Guardian name').fill('Priya Menon')
      await dialog.getByLabel('Phone number').fill('9876500021')
      await choose(dialog, 'Class', 'Class 3')
      await choose(dialog, 'Source', 'Phone')
      await press('Add lead')
    }
    await add()
    await closed()
    await add()
    await alert('Possible duplicate')
    await press('Add lead')
    await closed()
    await open('Contacts')
    await press('Duplicates')
    const pair = page.locator('.entry').filter({ hasText: 'Ishaan Menon' })
    await pair.getByRole('button', { name: 'Merge' }).click()
    await dialog.getByText('Lead to keep').waitFor()
    await press('Save merge')
    await closed()
    await pair.waitFor({ state: 'detached' })
  })

  useCase(
    'CRM-17',
    'Count response deadlines in office hours and check alerts',
    async ({ openTab }) => {
      const { page, dialog, press, closed, see } = await crm(openTab, 'CRM settings')
      await press('Rules')
      await see('Response hours')
      const hours = page.locator('.entry').filter({ hasText: 'Response hours' })
      await hours.getByRole('button', { name: 'Change' }).click()
      await dialog.getByText('Count response time in office hours only').click()
      await press('Save response hours')
      await closed()
      await hours.getByText(/Deadlines count office hours only: Mon, Tue/).waitFor()
      await page.getByRole('button', { name: /^Alerts, \d+ unread$/ }).click()
      const alerts = page.locator('.alerts-panel')
      await alerts.waitFor()
      // Make the list longer than the panel, then scroll it with the mouse wheel.
      await alerts.evaluate((x) => {
        const filler = document.createElement('div')
        filler.style.height = '1500px'
        x.append(filler)
      })
      await alerts.hover()
      await page.mouse.wheel(0, 300)
      await page.waitForFunction(() => document.querySelector('.alerts-panel').scrollTop > 0)
      await page.keyboard.press('Escape')
      await alerts.waitFor({ state: 'detached' })
      await page.getByRole('button', { name: /^Alerts, \d+ unread$/ }).click()
      await alerts.waitFor()
      await page.getByRole('heading', { level: 1 }).click()
      await alerts.waitFor({ state: 'detached' })
      await hours.getByRole('button', { name: 'Change' }).click()
      await dialog.getByText('Count response time in office hours only').click()
      await press('Save response hours')
      await closed()
      await hours.getByText('Deadlines count every hour, day and night.').waitFor()
    },
  )

  useCase('CRM-18', 'Take enquiries from the school website and ads', async ({ openTab }) => {
    const { page, dialog, press, closed, see, open, row } = await crm(openTab, 'CRM settings')
    await press('Lead capture')
    await see('Public enquiry form')
    await page.getByRole('button', { name: 'Change', exact: true }).click()
    await dialog.getByText('Accept enquiries from the public form').click()
    await dialog.getByLabel('Message above the form (optional)').fill('Ask about the open day.')
    await press('Save enquiry form')
    await closed()
    await page.locator('.capture .badge').getByText('Open', { exact: true }).waitFor()
    await page.getByRole('button', { name: /^(Make|Replace) key$/ }).click()
    const confirm = page.getByRole('alertdialog')
    if (await confirm.isVisible().catch(() => false))
      await confirm.getByRole('button', { name: 'Replace key' }).click()
    const key = page.getByLabel('New key. Copy it now, it is not shown again.')
    assert.match(await key.inputValue(), /^[0-9a-f]{40}$/)
    const form = await openTab()
    await form.page.goto(
      new URL('/apply/maple/enquire?utm_source=facebook&utm_campaign=Open%20day', form.page.url())
        .href,
    )
    await form.page.getByText('Ask about the open day.').waitFor()
    const fields = form.page.getByRole('form', { name: 'Enquiry form' })
    await fields.getByLabel('Parent or guardian name').fill('Arjun Das')
    await fields.getByLabel('Child’s name').fill('Rhea Das')
    await fields.getByLabel('Mobile number').fill('9876500031')
    await form.page.getByRole('button', { name: 'Send enquiry' }).click()
    await form.page.getByRole('heading', { name: 'Thank you' }).waitFor()
    await page.reload()
    await page.getByRole('heading', { name: 'CRM settings' }).waitFor()
    await open('Leads')
    await row('Rhea Das').click()
    await page.locator('.lead-links').getByText('Open day').waitFor()
    await page.locator('.lead-links').getByText('facebook').waitFor()
  })

  useCase('CRM-19', 'Move or reassign many leads at once', async ({ openTab }) => {
    const { page, dialog, press, choose, closed } = await crm(openTab, 'Leads')
    const boxes = page.getByRole('checkbox', { name: /^Select (?!all)/ })
    await boxes.nth(0).click()
    await boxes.nth(1).click()
    const bar = page.getByRole('region', { name: 'Selected leads' })
    await bar.getByText('2 selected').waitFor()
    await bar.getByRole('button', { name: 'Change stage' }).click()
    await choose(dialog, 'New stage', 'Contacted')
    await press('Save stage')
    await closed()
    await page
      .getByRole('status')
      .filter({ hasText: /leads moved/ })
      .waitFor()
    await boxes.nth(0).click()
    await boxes.nth(1).click()
    await bar.getByRole('button', { name: 'Change owner' }).click()
    await choose(dialog, 'Assigned to', 'Ananya Rao')
    await press('Save owner')
    await closed()
  })
  useCase('CRM-20', 'Compare campaigns by cost per admission', async ({ openTab }) => {
    const { page, dialog, press, closed, see, open } = await crm(openTab, 'CRM settings')
    await press('Campaigns')
    await press('New campaign')
    await dialog.getByLabel('Campaign name').fill('Open day')
    await dialog.getByLabel('Channel').fill('Facebook ads')
    await dialog.getByLabel('Spend so far (₹)').fill('25000')
    await press('Save campaign')
    await closed()
    const entry = page.locator('.entry').filter({ hasText: 'Open day' })
    await entry.getByText(/₹25,000 spent · \d+ leads/).waitFor()
    await open('Reports')
    await see('Campaigns')
    await page.locator('tr').filter({ hasText: 'Open day' }).getByText('₹25,000').first().waitFor()
  })

  useCase('CRM-21', 'Book a campus visit and follow up automatically', async ({ openTab }) => {
    const { page, dialog, press, choose, closed, see, open, alert } = await crm(
      openTab,
      'CRM settings',
    )
    await press('Automation')
    await press('New sequence')
    await dialog.getByLabel('Sequence name').fill('Visit follow-up')
    await choose(dialog, 'Starts when a lead reaches', 'Visit scheduled')
    await dialog.getByLabel('Message').fill('Thank you for visiting, {{guardian}}.')
    await press('Save sequence')
    await closed()
    await see('Visit scheduled → Visit follow-up')
    await open('Leads')
    await press('New lead')
    await dialog.getByLabel('Student name').fill('Zara Khan')
    await dialog.getByLabel('Guardian name').fill('Imran Khan')
    await dialog.getByLabel('Phone number').fill('9876500041')
    await choose(dialog, 'Class', 'Class 1')
    await choose(dialog, 'Source', 'Website')
    await press('Add lead')
    await closed()
    await page.getByText('Zara Khan').click()
    await press('Book visit')
    await choose(dialog, 'Host', 'Maya Roy')
    await press('Save visit')
    await closed()
    await page.locator('.lead-title').getByText('Visit scheduled').waitFor()
    await page.getByText(/Visit follow-up · step 1 of 1/).waitFor()
    await press('Stop sequence')
    await page.getByText(/Visit follow-up · stopped · Stopped by staff/).waitFor()
    await press('Update')
    await choose(dialog, 'Status', 'Attended')
    await press('Save visit')
    // The visit is still to come. The family came early, so the counsellor enters the real day.
    await alert('This visit has not happened yet')
    await dialog.getByLabel('Visit date', { exact: true }).fill(today())
    await press('Save visit')
    await closed()
    await page.locator('.lead-links .badge').getByText('Attended').waitFor()
    await page.getByText(/\+20 · Visited the school/).waitFor()
  })

  useCase(
    'CRM-22',
    'Pay a referral reward when a referred family joins',
    async ({ openTab, seed }) => {
      const { page, dialog, press, choose, closed } = await crm(openTab, 'Leads')
      await press('New lead')
      await dialog.getByLabel('Student name').fill('Kabir Sen')
      await dialog.getByLabel('Guardian name').fill('Rina Sen')
      await dialog.getByLabel('Phone number').fill('9876500051')
      await choose(dialog, 'Class', 'Class 5')
      await choose(dialog, 'Source', 'Referral')
      await dialog.getByLabel('Referred by').fill('Asha Nair')
      await press('Add lead')
      await closed()
      await page.getByText('Kabir Sen').click()
      await page.getByText('Asha Nair').waitFor()
      // Kabir is admitted through his admission case (ONB use cases); a fixture stands in here.
      await seed(new URL(page.url()).searchParams.get('lead'))
      await page.reload()
      await page.getByText(/Owed to Asha Nair/).waitFor()
      await press('Mark reward given')
      await page.getByText('Asha Nair · reward paid').waitFor()
    },
  )
  useCase('CRM-23', 'Save a filtered view of leads', async ({ openTab }) => {
    const { page, choose, press, button } = await crm(openTab, 'Leads')
    await choose(page, 'Filter source', 'Website')
    await choose(page, 'Rows per page', '25 per page')
    await press('Save view')
    await page.getByLabel('View name').fill('Website leads')
    await press('Save')
    await choose(page, 'Filter source', 'All sources')
    await choose(page, 'Saved views', 'Website leads')
    await page.getByRole('combobox', { name: 'Filter source' }).getByText('Website').waitFor()
    await page.getByRole('combobox', { name: 'Rows per page' }).getByText('25 per page').waitFor()
    await press('Delete view')
    await button('Delete view').waitFor({ state: 'detached' })
  })

  useCase('CRM-24', 'Install CampusWeave as an app', async ({ openTab }) => {
    const { page } = await openTab()
    const link = await page.locator('link[rel="manifest"]').getAttribute('href')
    assert.equal(link, '/manifest.webmanifest')
    const manifest = await (await page.request.get(new URL(link, page.url()).href)).json()
    assert.equal(manifest.name, 'CampusWeave')
    assert.equal(manifest.display, 'standalone')
    for (const icon of manifest.icons.filter((i) => i.type === 'image/png')) {
      const res = await page.request.get(new URL(icon.src, page.url()).href)
      assert.equal(res.status(), 200, icon.src)
    }
    assert.ok(manifest.icons.some((i) => i.sizes === '512x512'))
  })

  useCase('CRM-25', 'Add photos of a child and a guardian to a lead', async ({ openTab }) => {
    const { page, savePhoto, open } = await crm(openTab, 'Leads')
    const row = page.locator('tbody tr').filter({ hasNotText: 'Admitted' }).first()
    const child = (await row.locator('.person').innerText()).split('\n').at(-1).trim()
    await row.locator('.person').click()
    await page.locator('.lead-title .photo-button').click()
    await savePhoto(await portrait(page, '#0f766e'))
    await page.locator('.lead-title img').waitFor()
    await page.locator('.thread-head .photo-button').click()
    await savePhoto(await portrait(page, '#9a3412'))
    await page.locator('.thread-head img').waitFor()
    await open('Leads')
    await page.locator('tr').filter({ hasText: child }).locator('.avatar img').first().waitFor()
    await open('Contacts')
    await page.locator('.entry .avatar img').first().waitFor()
  })

  useCase('CRM-26', 'Choose how messages reach families', async ({ openTab }) => {
    const { page, dialog, press, button, choose, closed, see, alert, fits } = await crm(
      openTab,
      'CRM settings',
    )
    await press('Messaging')
    const channels = page.locator('.entry').filter({ hasText: 'Channels and SMS' })
    await channels.getByText(/WhatsApp, then Email, then SMS/).waitFor()
    await channels.getByRole('button', { name: 'Change' }).click()
    await choose(dialog, 'First choice', 'Email')
    await choose(dialog, 'Second choice', 'Email')
    await choose(dialog, 'Third choice', 'None')
    await press('Save channels and SMS')
    await alert(/Choose each channel once/)
    await choose(dialog, 'Second choice', 'SMS')
    await choose(dialog, 'SMS service', 'MSG91 (about 25 paise each)')
    await dialog.getByLabel('Review link').fill('https://example.org/maple-review')
    await press('Save channels and SMS')
    await closed()
    await channels.getByText(/Email, then SMS/).waitFor()
    await see('Never used for families')
    // The review request is off until the school turns it on, and keeps its link placeholder.
    await page.getByText(/No channel is connected yet, so these wait in Tasks/).waitFor()
    const review = page.getByRole('button', { name: /^Review request/ })
    await review.click()
    // The preview follows the wording, and a detail is added with a press.
    const email = dialog.frameLocator('iframe[title="Email preview"]')
    await email.getByRole('link', { name: 'Write a review' }).waitFor()
    const subject = dialog.getByLabel('Email subject')
    await subject.fill('Thank you, ')
    await dialog.getByRole('button', { name: 'Guardian’s name' }).click()
    assert.equal(await subject.inputValue(), 'Thank you, {guardian}')
    await email.getByRole('heading', { name: 'Thank you, Test Parent' }).waitFor()
    await dialog.getByRole('button', { name: 'SMS', exact: true }).click()
    await dialog.getByText('Charged as 1 SMS here.').waitFor()
    await dialog.getByText('This demo sends nothing.').waitFor()
    await dialog.getByText('Send this message').click()
    await dialog.getByLabel('Days after the admission').fill('5')
    const wording = dialog.locator('textarea')
    const text = await wording.inputValue()
    await wording.fill('Dear {guardian}, please review us.')
    await press('Save message')
    await alert(/review_link/)
    await wording.fill(text)
    await choose(dialog, 'Send by', 'Channels chosen for this message')
    await choose(dialog, 'First choice', 'SMS')
    await press('Save message')
    await closed()
    await review.getByText(/5 days after the admission is complete · SMS/).waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits()
    await review.click()
    await dialog.getByText('Send yourself a sample').waitFor()
    await fits()
    await press('Cancel')
    assert.ok(await button('Messaging').isVisible())
  })

  useCase('CRM-27', 'Send a message by hand when no channel can', async ({ openTab, call }) => {
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    const id = randomUUID()
    const made = await call('enquiries', admin, {
      id,
      student: 'Zoya Merchant',
      guardian: 'Farah Merchant',
      source: 'Referral',
      phone: '9844400031',
      email: '',
      grade: 6,
      followUp: null,
      note: '',
    })
    assert.equal(made.status, 201, JSON.stringify(made.data))
    const won = await call('crm', admin, {
      action: 'deal',
      lead: id,
      stage: 'Won',
      title: 'Admission',
      amount: 0,
      due: '2030-04-01',
      probability: 100,
      reason: '',
    })
    assert.equal(won.status, 201, JSON.stringify(won.data))
    for (let i = 0; i < 40; i++) {
      const { data } = await call('crm/messages', admin)
      if (data.messages.some((m) => m.lead === id)) break
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    const { page, press, fits } = await crm(openTab, 'Tasks')
    await press('Send by hand')
    const message = page.locator('.waiting-message').filter({ hasText: 'Zoya Merchant' })
    await message.getByText(/Dear Farah Merchant, Zoya Merchant's place/).waitFor()
    const link = await message.getByRole('link', { name: 'Open WhatsApp' }).getAttribute('href')
    assert.match(link, /^https:\/\/wa\.me\/919844400031\?text=.*onboard/)
    await page.setViewportSize({ width: 390, height: 844 })
    await fits()
    await message.getByRole('button', { name: /Mark as sent/ }).click()
    await message.waitFor({ state: 'detached' })
  })

  useCase('CRM-28', 'Upload a list of leads and undo it', async ({ openTab }) => {
    const { page, dialog, confirm, press, closed, fits, phone } = await crm(openTab, 'Leads')
    await press('Upload leads')
    await dialog
      .getByLabel('Or paste rows')
      .fill('Farida Shaikh, 98765 40001\nGopal Menon 98765 40002\nShort Number, 98765')
    await press('Next')
    await dialog.getByText('Farida Shaikh, Gopal Menon').waitFor()
    await phone('Match columns')
    await press('Check rows')
    await dialog.getByText('Mobile must be a 10-digit Indian number').waitFor()
    await phone('Check rows')
    await press('Add 2 leads')
    await dialog.getByText('Enter where this list came from.').waitFor()
    await dialog.getByLabel('Where did this list come from?').fill('Pune education fair')
    await press('Add 2 leads')
    await closed()
    const row = page.locator('tr').filter({ hasText: 'Farida Shaikh' })
    await row.getByText('Class not known').waitFor()
    await row.getByText('New', { exact: true }).waitFor()
    await press('Upload leads')
    await press('Past uploads')
    await dialog.getByText('Pune education fair').waitFor()
    await fits('Past uploads')
    await press('Undo')
    await confirm.getByRole('button', { name: 'Undo upload' }).click()
    await dialog.getByText('2 removed', { exact: true }).waitFor()
    await row.waitFor({ state: 'detached' })
  })

  useCase('CRM-29', 'Download leads', async ({ openTab }) => {
    const { page, choose, press } = await crm(openTab, 'Leads')
    await choose(page, 'Filter source', 'Website')
    const [file] = await Promise.all([page.waitForEvent('download'), press('Download')])
    assert.match(file.suggestedFilename(), /-leads\.csv$/)
    const [header, ...rows] = readFileSync(await file.path(), 'utf8').split('\r\n')
    assert.match(header, /"Student","Parent","Mobile"/)
    assert.ok(rows.length > 0 && rows.every((r) => r.includes('"Website"')))
  })

  useCase('CRM-30', 'See who did what on a new lead and what to do next', async ({ openTab }) => {
    const { page, dialog, confirm, press, choose, closed, see, phone } = await crm(openTab, 'Leads')
    await press('New lead')
    await dialog.getByLabel('Guardian email').fill('nisha.rao@example.org')
    await dialog.getByLabel('Student name').fill('Dev Rao')
    await dialog.getByLabel('Guardian name').fill('Nisha Rao')
    await choose(dialog, 'Class', 'Class 4')
    await choose(dialog, 'Source', 'Phone')
    await dialog.getByLabel('Notes').fill('Asked about the school bus.')
    await press('Add lead')
    await closed()
    await page.getByText('Dev Rao').click()
    const side = page.locator('.lead-links')
    const note = page.locator('.bubble.Note')
    await note.getByText('Asked about the school bus.').waitFor()
    await note.getByText('By Ananya Rao').waitFor()
    await page
      .locator('.thread-meta')
      .getByText(/First reply due by/)
      .waitFor()
    await side.getByText('Not set', { exact: true }).waitFor()
    await side.getByText('20 · Every lead starts here').waitFor()
    await side.getByText('Lead score · 30 (Too early to tell)').waitFor()
    await phone('New lead')
    await press('Mark as replied')
    await confirm.getByRole('button', { name: 'Mark as replied' }).click()
    await page.locator('.thread-meta').getByText('First reply sent on time').waitFor()
    assert.equal(await page.getByRole('button', { name: 'Mark as replied' }).count(), 0)
    await press('Set a follow-up date')
    await dialog.getByLabel('Follow-up date', { exact: true }).fill('07/05/2030')
    await dialog.getByLabel('Notes').fill('Asked about the bus from Baner.')
    await press('Save changes')
    await closed()
    await note.getByText('Asked about the bus from Baner.').waitFor()
    await page.getByRole('button', { name: 'Set a follow-up date' }).waitFor({ state: 'detached' })
    await press('Activity')
    const event = page.locator('.history-panel .entry').filter({ hasText: 'notes updated' })
    // The worker adds the entry a moment later.
    for (let i = 0; i < 20 && !(await event.count()); i++) {
      await page.waitForTimeout(500)
      await press('Note')
      await press('Activity')
    }
    await see('Follow-up date, notes updated')
    await event.getByText(/Ananya Rao · /).waitFor()
  })

  useCase('CRM-31', 'See only the channels the school has set up', async ({ openTab }) => {
    const { page, press, open, see } = await crm(openTab, 'Leads')
    const tabs = page.locator('.convo-tabs button')
    const names = async (expected) => {
      await page.waitForFunction(
        (n) => document.querySelectorAll('.convo-tabs button').length === n,
        expected.length,
      )
      assert.deepEqual(await tabs.allTextContents(), expected)
    }
    // A staff server with no accounts, then with Gmail only. Saving a note loads the settings again.
    let live = []
    await page.route('**/api/workspace', async (route) => {
      const response = await route.fetch()
      const data = await response.json()
      data.crm.staffOnly = true
      for (const c of data.crm.connections) c.live = live.includes(c.provider)
      await route.fulfill({ response, json: data })
    })
    const save = async (text) => {
      await press('Note')
      await page.getByLabel('Message', { exact: true }).fill(text)
      await press('Save note')
      await page.locator('.bubble.Note').getByText(text).waitFor()
    }
    await open('Inbox')
    await save('Phoned from the office.')
    await names(['Note', 'Activity'])
    await see('Set up channels')
    live = ['Gmail']
    await save('Mailbox connected.')
    await names(['Email', 'Note', 'Activity'])
    assert.equal(await page.getByRole('button', { name: 'Set up channels' }).count(), 0)
  })

  useCase('CRM-32', 'Keep writing to one family while others get in touch', async ({ openTab }) => {
    const { page, press, open } = await crm(openTab, 'Inbox')
    const guardian = page.locator('.thread-head b').first()
    const first = page.locator('.thread-list button').first()
    const mine = await guardian.innerText()
    await page.getByLabel('Subject').fill('Your visit on Saturday')
    // Another family writes in from a second counsellor's screen and moves to the top.
    const other = await crm(openTab, 'Contacts')
    await other.page.getByLabel('Search CRM').fill('Meera')
    await other.page
      .getByRole('button', { name: /^Message / })
      .first()
      .click()
    await other.press('Note')
    await other.page.getByLabel('Message', { exact: true }).fill('Asked about the hostel.')
    await other.press('Save note')
    await other.page.locator('.bubble.Note').getByText('Asked about the hostel.').waitFor()
    await press('Refresh data')
    await page.waitForFunction(
      (name) => !document.querySelector('.thread-list button')?.textContent.includes(name),
      mine,
    )
    assert.ok(!(await first.innerText()).includes(mine))
    assert.equal(await guardian.innerText(), mine)
    assert.equal(await page.getByLabel('Subject').inputValue(), 'Your visit on Saturday')
    // Nobody but staff can own a lead.
    await open('Leads')
    await page.getByRole('combobox', { name: 'Filter owner' }).click()
    assert.equal(await page.getByRole('option', { name: 'Automation' }).count(), 0)
  })

  useCase('CRM-33', 'Edit the same lead from two desks', async ({ openTab }) => {
    const name = 'Dev Rao'
    const desks = [await crm(openTab, 'Leads'), await crm(openTab, 'Leads')]
    const [one, two] = desks
    const edit = async ({ page, press }) => {
      await page.getByText(name).first().click()
      await press('Edit lead')
    }
    for (const desk of desks) await edit(desk)
    await label(one.dialog, 'City').fill('Pune')
    await one.press('Save changes')
    await one.closed()
    // A different field: both changes are kept.
    await label(two.dialog, 'Relationship').fill('Mother')
    await two.press('Save changes')
    await two.closed()
    await two.press('Edit lead')
    assert.equal(await label(two.dialog, 'City').inputValue(), 'Pune')
    assert.equal(await label(two.dialog, 'Relationship').inputValue(), 'Mother')
    // The same field: the second counsellor is asked, and what they typed stays.
    await one.press('Edit lead')
    await label(one.dialog, 'City').fill('Mumbai')
    await one.press('Save changes')
    await one.closed()
    await label(two.dialog, 'City').fill('Nashik')
    await two.press('Save changes')
    await two.alert('Someone else also changed')
    assert.equal(await label(two.dialog, 'City').inputValue(), 'Nashik')
    // Cancel keeps the other person's change, and the page behind shows it.
    await two.press('Cancel')
    await two.closed()
    await two.page.locator('.lead-links').getByText('Mumbai').waitFor()
    await two.press('Edit lead')
    assert.equal(await label(two.dialog, 'City').inputValue(), 'Mumbai')
    // Saving again uses their own.
    await one.press('Edit lead')
    await label(one.dialog, 'City').fill('Thane')
    await one.press('Save changes')
    await one.closed()
    await label(two.dialog, 'City').fill('Nashik')
    await two.press('Save changes')
    await two.alert('Someone else also changed')
    await two.press('Save changes')
    await two.closed()
    await two.page.locator('.lead-links').getByText('Nashik').waitFor()
  })

  useCase('CRM-34', 'Close a lead by losing its deal, and reopen it', async ({ openTab }) => {
    const { page, dialog, press, open, choose, closed } = await crm(openTab, 'Leads')
    await press('New lead')
    await dialog.getByLabel('Student name').fill('Rohan Pillai')
    await dialog.getByLabel('Guardian name').fill('Leela Pillai')
    await dialog.getByLabel('Phone number').fill('9000004434')
    await choose(dialog, 'Class', 'Class 4')
    await choose(dialog, 'Source', 'Phone')
    await press('Add lead')
    await closed()
    await page.getByText('Rohan Pillai').first().click()
    await press('Convert to deal')
    await dialog.getByLabel('Value (₹)').fill('30000')
    await press('Save deal')
    await closed()
    await page.getByRole('button', { name: 'Convert to deal' }).waitFor({ state: 'detached' })
    const deal = async (stage) => {
      await open('Deals')
      const card = page.locator('article').filter({ hasText: 'Rohan Pillai' })
      await card.getByRole('button', { name: 'Edit deal' }).click()
      await choose(dialog, 'Deal stage', stage)
      if (stage === 'Lost') await dialog.getByLabel('Reason for loss').fill('Too far from home')
      await press('Save deal')
      await closed()
      await open('Leads')
      await page.getByText('Rohan Pillai').first().click()
    }
    await deal('Lost')
    await page.locator('.lead-title').getByText('Lost', { exact: true }).waitFor()
    await page.getByText('Too far from home').first().waitFor()
    await deal('Qualified')
    await page.locator('.lead-title').getByText('Contacted', { exact: true }).waitFor()
  })

  useCase('CRM-35', 'Change one deal, task and owner from two desks', async ({ openTab, call }) => {
    const owners = ['Farah Qureshi', 'Joel DSouza']
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    for (const [i, name] of owners.entries())
      await call('crm', admin, {
        action: 'staff',
        login: 'counsellor-' + (i + 1),
        name,
        active: true,
        password: randomUUID(),
        role: 'Counsellor',
      })
    const desks = [await crm(openTab, 'Leads'), await crm(openTab, 'Leads')]
    const [one, two] = desks
    await one.press('New lead')
    await one.dialog.getByLabel('Student name').fill('Tanvi Kulkarni')
    await one.dialog.getByLabel('Guardian name').fill('Sunil Kulkarni')
    await one.dialog.getByLabel('Phone number').fill('9000004435')
    await one.choose(one.dialog, 'Class', 'Class 3')
    await one.choose(one.dialog, 'Source', 'Phone')
    await one.press('Add lead')
    await one.closed()
    await one.page.getByText('Tanvi Kulkarni').first().click()
    await one.press('Add task')
    await one.dialog.getByLabel('Task title').fill('Call the father')
    await one.press('Save task')
    await one.closed()
    await one.press('Convert to deal')
    await one.dialog.getByLabel('Value (₹)').fill('30000')
    await one.press('Save deal')
    await one.closed()
    await two.press('Refresh data')
    await two.page.getByText('Tanvi Kulkarni').first().click()

    // Different fields of the deal: both changes are kept.
    for (const desk of desks) await desk.press('Edit deal')
    await one.dialog.getByLabel('Value (₹)').fill('35000')
    await one.press('Save deal')
    await one.closed()
    await two.dialog.getByLabel('Probability (%)').fill('80')
    await two.press('Save deal')
    await two.closed()
    const deal = two.page.locator('.linked-deal')
    await deal.getByText('₹35,000').waitFor()
    await deal.getByText('80%').waitFor()

    // The same field of the task: the second person is asked, and what they typed stays.
    const task = ({ page }) =>
      page
        .locator('.lead-links .panel')
        .filter({ has: page.getByRole('heading', { name: 'Tasks' }) })
        .locator('div', { hasText: 'Call the father' })
        .getByRole('button', { name: 'Edit' })
    for (const desk of desks) await task(desk).click()
    await one.dialog.getByLabel('Task title').fill('Call the father at work')
    await one.press('Save task')
    await one.closed()
    await two.dialog.getByLabel('Task title').fill('Call the mother')
    await two.press('Save task')
    await two.alert('Someone else also changed the title')
    assert.equal(await two.dialog.getByLabel('Task title').inputValue(), 'Call the mother')
    await two.press('Save task')
    await two.closed()
    await two.page.locator('.lead-links').getByText('Call the mother').waitFor()

    // The owner: the second person learns who has the lead now.
    for (const [i, desk] of desks.entries()) {
      await desk.press('Change owner')
      await desk.choose(desk.dialog, 'Assigned to', owners[i])
    }
    await one.press('Save owner')
    await one.closed()
    await two.press('Save owner')
    await two.alert('Someone else has just given this lead to ' + owners[0])
    await two.press('Save owner')
    await two.closed()
  })

  useCase('CRM-36', 'Add the same family from two desks', async ({ openTab }) => {
    const desks = [await crm(openTab, 'Leads'), await crm(openTab, 'Leads')]
    for (const { dialog, press, choose } of desks) {
      await press('New lead')
      await dialog.getByLabel('Student name').fill('Ishaan Bose')
      await dialog.getByLabel('Guardian name').fill('Mita Bose')
      await dialog.getByLabel('Phone number').fill('9000004436')
      await choose(dialog, 'Class', 'Class 2')
      await choose(dialog, 'Source', 'Walk-in')
    }
    await Promise.all(desks.map((desk) => desk.press('Add lead')))
    // One desk saves the lead. The other is told, and adds nothing.
    const warned = await Promise.any(
      desks.map(async (desk) => {
        await desk.alert('Ishaan Bose is already a lead')
        return desk
      }),
    )
    const other = desks.find((desk) => desk !== warned)
    await other.closed()
    await warned.press('Cancel')
    await warned.press('Refresh data')
    await warned.row('Ishaan Bose').waitFor()
    assert.equal(await warned.row('Ishaan Bose').count(), 1)
  })

  useCase('CRM-37', 'Enquire for a second child of the same family', async ({ openTab }) => {
    const { page, open, row } = await crm(openTab, 'Leads')
    const form = await openTab()
    await form.page.goto(new URL('/apply/maple/enquire', form.page.url()).href)
    const fields = form.page.getByRole('form', { name: 'Enquiry form' })
    const send = () => form.press('Send enquiry')
    await fields.getByLabel('Parent or guardian name').fill('Leena Thomas')
    await fields.getByLabel('Child’s name').fill('Neil Thomas')
    await fields.getByLabel('Mobile number').fill('12345')
    await send()
    await form.alert('Enter a 10 digit mobile number', form.page)
    await fields.getByLabel('Mobile number').fill('+91 90000 04437')
    await send()
    await form.heading('Thank you')
    await form.press('Enquire for another child')
    // The parent's own details are still there.
    assert.equal(await fields.getByLabel('Parent or guardian name').inputValue(), 'Leena Thomas')
    await fields.getByLabel('Child’s name').fill('Nora Thomas')
    await send()
    await form.heading('Thank you')
    await form.phone('Enquiry sent')
    await page.reload()
    await open('Leads')
    await row('Neil Thomas').waitFor()
    await row('Nora Thomas').waitFor()
  })

  useCase('CRM-38', 'Add a connector account from the settings', async ({ openTab }) => {
    const { page, dialog, press, closed, alert, fits } = await crm(openTab, 'CRM settings')
    // A real school where nothing is set up yet. The save is answered here, so no account is kept.
    let sent
    await page.route('**/api/workspace', async (route) => {
      const response = await route.fetch()
      const data = await response.json()
      data.crm.staffOnly = true
      for (const c of data.crm.connections) {
        c.canConfigure = true
        c.live = c.configured = c.provider === sent?.provider
      }
      await route.fulfill({ response, json: data })
    })
    await page.route('**/api/crm', async (route) => {
      const body = route.request().postDataJSON()
      if (body.action !== 'preference') return route.continue()
      sent = body
      await route.fulfill({ status: 201, json: { ok: true } })
    })
    await page.reload()
    await press('Connectors')
    const group = (name) => page.getByRole('region', { name, exact: true })
    for (const [name, cards, note] of [
      ['Email', ['Gmail', 'Outlook'], /turns on email across CampusWeave/],
      ['Calls and SMS', ['Twilio', 'Exotel', 'MSG91'], /turns on phone calls .* and SMS/],
      ['Live messaging', ['WhatsApp'], /turns on WhatsApp chats/],
    ]) {
      await group(name).getByRole('heading', { level: 3 }).first().waitFor()
      assert.deepEqual(
        await group(name).getByRole('heading', { level: 3 }).allTextContents(),
        cards,
      )
      await group(name).getByRole('note').getByText(note).waitFor()
    }
    const card = (name) => page.locator('.connections article').filter({ hasText: name })
    await card('Gmail').getByText('Not set up').waitFor()
    await card('Gmail').getByRole('button', { name: 'Configure' }).click()
    await dialog.getByLabel('OAuth client ID').fill('client')
    await dialog.getByLabel('Client secret').fill('secret')
    await press('Save connector')
    await alert(/Refresh token is required/)
    await dialog.getByLabel('Refresh token').fill('refresh')
    await press('Save connector')
    await closed()
    await card('Gmail').getByText('Account saved').waitFor()
    assert.deepEqual(sent, {
      action: 'preference',
      provider: 'Gmail',
      account: { clientId: 'client', clientSecret: 'secret', refreshToken: 'refresh' },
      enabled: true,
      retention: 30,
    })
    // The school's own web address is filled in for the calling service.
    await card('Twilio').getByRole('button', { name: 'Configure' }).click()
    assert.equal(
      await dialog.getByLabel('HTTPS callback URL').inputValue(),
      new URL(page.url()).origin + '/api/hooks/maple/Twilio',
    )
    await press('Cancel')
    await page.setViewportSize({ width: 390, height: 844 })
    await fits()
  })

  useCase('CRM-39', 'Start the day from the CRM home', async ({ openTab }) => {
    const { page, press, app, choose, fits, dialog } = await openTab()
    await app('CRM')
    const list = page.getByRole('region', { name: /Do these first|Due today|Overdue/ })
    await page.getByRole('link', { name: /New in inbox/ }).waitFor()
    await page.getByRole('region', { name: 'Today’s schedule' }).waitFor()
    await press('Everyone')
    // A tile shows its own part of the list, and a second press shows everything again.
    const due = page.getByRole('button', { name: /^Due today/ })
    await due.click()
    await page.getByRole('heading', { name: 'Due today', exact: true }).waitFor()
    assert.equal(await list.getByText(/^Overdue \d/).count(), 0)
    await due.click()
    await page.getByRole('heading', { name: 'Do these first' }).waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('CRM home on a phone')
    await page.setViewportSize({ width: 1440, height: 1000 })
    await list.getByRole('link').first().click()
    await page.waitForURL(/admissions\?lead=|crm\/(support|tasks)/)

    // The deadline is a setting of the school.
    await page.goto(new URL('/crm/settings', page.url()).href)
    await press('Rules')
    const card = page.locator('.panel.entry').filter({ hasText: 'Requests from families' })
    await card.getByText('within one school day').waitFor()
    await card.getByRole('button', { name: 'Change' }).click()
    await choose(dialog, 'Resolve within', '2 school days')
    await press('Save requests from families')
    await card.getByText('within 2 school days').waitFor()
    await card.getByRole('button', { name: 'Change' }).click()
    await choose(dialog, 'Resolve within', 'One school day')
    await press('Save requests from families')
    await card.getByText('within one school day').waitFor()
  })
}
