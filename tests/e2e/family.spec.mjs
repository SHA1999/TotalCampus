import assert from 'node:assert/strict'
import { student } from './data.mjs'

async function family(openTab, login) {
  const tab = await openTab()
  await tab.signIn(login)
  await tab.button('Open Portal').waitFor()
  await tab.app('Portal')
  // Portal tabs can carry a count after the name, such as "Alerts 2".
  const view = (name) => tab.page.getByRole('button', { name: new RegExp('^' + name) }).click()
  return { ...tab, view }
}
async function erp(openTab, section) {
  const tab = await openTab()
  await tab.app('ERP')
  await tab.open(section)
  return tab
}

export default function familyUseCases(useCase) {
  useCase('POR-06', 'Pay a bill online as a parent', async ({ openTab }) => {
    const { page, press } = await family(openTab, 'portalparent')
    await press('Fees')
    await page.getByRole('button', { name: /^Pay ₹.* online$/ }).click()
    const pay = page.getByRole('dialog')
    // The demo uses a sandbox gateway, so no money moves.
    await pay.getByText('no money moves').waitFor()
    await pay.getByRole('button', { name: 'Make it fail' }).click()
    await pay.getByRole('alert').filter({ hasText: 'Nothing was charged' }).waitFor()
    await pay.getByRole('button', { name: 'Pay (test)' }).click()
    await pay.waitFor({ state: 'hidden' })
    await page.getByRole('status').filter({ hasText: 'paid' }).waitFor()
    await page.getByText('Paid online').first().waitFor()
    // A student sees the payment but cannot pay.
    const learner = await family(openTab, 'portalstudent')
    await learner.press('Fees')
    await learner.page.getByText('Paid online').first().waitFor()
    assert.equal(await learner.page.getByRole('button', { name: /online$/ }).count(), 0)
  })

  useCase('MSG-01', 'Write to the school office and get a reply', async ({ openTab }) => {
    const parent = await family(openTab, 'portalparent')
    const form = parent.page.getByRole('dialog')
    await parent.view('Messages')
    await parent.press('New message')
    await form.getByLabel('Subject').fill('Bus pickup')
    await form.getByLabel('Message').fill('Has the morning pickup time changed?')
    await parent.press('Send message')
    await form.waitFor({ state: 'hidden' })
    await parent.page.getByRole('heading', { name: 'Bus pickup' }).waitFor()
    const office = await erp(openTab, 'Family messages')
    await office.page.getByRole('button', { name: /Bus pickup/ }).click()
    await office.page
      .locator('.request-messages')
      .getByText('Has the morning pickup time changed?')
      .waitFor()
    await office.page.getByLabel(/^Message to/).fill('No, it is still 7:40.')
    await office.press('Send')
    await office.page.locator('.request-messages').getByText('No, it is still 7:40.').waitFor()
    await parent.page.reload()
    await parent.view('Messages')
    await parent.page.getByRole('button', { name: /Bus pickup/ }).click()
    await parent.page.getByText('No, it is still 7:40.').first().waitFor()
  })

  useCase('MSG-02', 'Choose which alerts families get and check delivery', async ({ openTab }) => {
    const { page, dialog, press, button, closed } = await erp(openTab, 'Notifications')
    await press(/edit Leave decision by Email$/)
    await dialog.getByRole('checkbox', { name: 'Send this alert to families' }).click()
    await dialog.getByLabel('Message').fill('Leave for {student}: {status}.')
    await press('Save template')
    await closed()
    await button(/edit Leave decision by Email$/)
      .getByText('On · edited')
      .waitFor()
    // Email is on but no email connector is saved, so those alerts are logged as skipped.
    await page.getByRole('note').filter({ hasText: 'Email is turned on' }).waitFor()
    await press('Delivery log')
    // The worker delivers alerts each second, and the log shows what was delivered when it loaded.
    const delivered = page.getByText('New message about ' + student).first()
    for (let i = 0; i < 10 && !(await delivered.isVisible()); i++) {
      await page.waitForTimeout(1000)
      await page.reload()
      await press('Delivery log')
    }
    await delivered.waitFor()
  })

  useCase('MSG-03', 'Read, mute and clear alerts as a parent', async ({ openTab }) => {
    const { page, press, view, fits } = await family(openTab, 'portalparent')
    await view('Alerts')
    await page.getByText('New message about ' + student).waitFor()
    await page.getByRole('checkbox', { name: 'Notice by In-app' }).click()
    await page.getByRole('checkbox', { name: 'Notice by In-app', checked: false }).waitFor()
    assert.ok(await page.getByRole('checkbox', { name: 'Notice by SMS' }).isDisabled())
    await press('Mark all read')
    await page.getByText('You are up to date.').waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('Alerts')
  })

  useCase('MSG-04', 'Resolve what a parent asked within a school day', async ({ openTab }) => {
    const parent = await family(openTab, 'portalparent')
    await parent.view('Messages')
    await parent.press('New message')
    const form = parent.page.getByRole('dialog')
    await form.getByLabel('Subject').fill('Bus fee charged twice')
    await form.getByLabel('Message').fill('The December bus fee was taken twice.')
    await parent.press('Send message')
    await form.waitFor({ state: 'hidden' })
    await parent.page.locator('.thread-view').getByText('Received').waitFor()

    const office = await openTab()
    const { page, press, open, fits } = office
    await office.app('CRM')
    // The number on the home page opens the list it counts.
    await page.getByRole('link', { name: /Support requests/ }).click()
    await office.heading('Support')
    const list = page.getByRole('list', { name: 'Requests' })
    await list.getByRole('button', { name: /Bus fee charged twice/ }).click()
    const request = page.getByRole('region', { name: 'Bus fee charged twice' })
    await request.getByText('The December bus fee was taken twice.').waitFor()
    await press('Private note')
    await request.getByLabel('Private note').last().fill('Accounts confirmed two payments.')
    await press('Save note')
    await request.getByText(/^Private note · /).waitFor()
    await request.getByLabel(/^Message to/).fill('Which card did you use?')
    // What was typed is never lost by closing the request.
    await press('Mark as resolved')
    await request.getByRole('alert').filter({ hasText: 'Send or clear' }).waitFor()
    await press('Ask and wait for family')
    await request.getByText('Waiting for the family', { exact: true }).waitFor()

    await parent.page.reload()
    await parent.view('Messages')
    await parent.page.getByRole('button', { name: /Bus fee charged twice/ }).click()
    const thread = parent.page.locator('.thread-view')
    await thread.getByText('Waiting for your answer').waitFor()
    assert.equal(await thread.getByText('Accounts confirmed two payments.').count(), 0)
    await parent.page.getByLabel('Reply').fill('The one ending in 1111.')
    await parent.press('Send reply')
    await thread.getByText('Being handled').waitFor()

    await page.reload()
    await list.getByRole('button', { name: /Bus fee charged twice/ }).click()
    await request.getByText('The one ending in 1111.').waitFor()
    await press('Mark as resolved')
    await office.button('Open again').waitFor()
    await press('Resolved')
    await list.getByRole('button', { name: /Bus fee charged twice/ }).waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('Support on a phone')
    await press('Back to requests')
    await list.waitFor()
    await page.setViewportSize({ width: 1440, height: 1000 })
    await open('Inbox')

    await parent.page.reload()
    await parent.view('Messages')
    await parent.page.getByRole('button', { name: /Bus fee charged twice.*Resolved/ }).waitFor()
  })
}
