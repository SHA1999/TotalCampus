import assert from 'node:assert/strict'

// Starts and ends in ERP as the Maple Grove administrator. Test Learner Rao has a verified guardian.
export async function portalJourney({ page, button, dialog, choose, switchProduct, openTab }) {
  const password = 'samplepassphrase123'
  const closed = () => dialog.waitFor({ state: 'hidden' })
  await button('Home').click()
  await button('Team access').click()
  for (const [name, login, role] of [
    ['Portal Parent', 'portalparent', 'Parent'],
    ['Portal Student', 'portalstudent', 'Student'],
  ]) {
    await button('New member').click()
    await dialog.getByLabel('Full name').fill(name)
    await dialog.getByLabel('Username').fill(login)
    await dialog.getByLabel('Password').fill(password)
    await dialog.getByRole('checkbox', { name: 'CRM User', exact: true }).click()
    await dialog.getByRole('checkbox', { name: role, exact: true }).click()
    await button('Save team member').click()
    await closed()
    await page.getByText(name, { exact: true }).waitFor()
  }

  const signIn = async (login) => {
    const tab = await openTab()
    const press = (name) => tab.getByRole('button', { name, exact: true }).click()
    await press(/switch schools$/)
    await tab.getByText('Sign in with a username').click()
    await tab.getByLabel('Username').fill(login)
    await tab.getByLabel('Password').fill(password)
    await press('Sign in')
    await tab.getByRole('button', { name: 'Open Portal', exact: true }).waitFor()
    assert.equal(await tab.locator('.app-card').count(), 2)
    await press('Open Portal')
    await tab.getByRole('heading', { name: 'Portal', exact: true }).waitFor()
    const snap = async (name) => {
      await tab.evaluate(() => document.fonts.ready)
      await tab.screenshot({ path: '.local/portal-' + name + '.png', fullPage: true })
    }
    return { tab, press, snap }
  }
  const parent = await signIn('portalparent')
  await parent.tab.getByText('No student is linked to your sign-in yet.').waitFor()

  await switchProduct('ERP')
  await button('Students').click()
  const openStudent = () => button('Open student record for Test Learner Rao').press('Enter')
  await openStudent()
  await button('Link sign-in').click()
  await dialog.getByText('Link a portal sign-in to').waitFor()
  await choose(dialog, 'Sign-in', 'Portal Parent (portalparent)')
  await button('Link sign-in').click()
  await dialog.getByText('portalparent', { exact: true }).waitFor()
  await button('Link student sign-in').click()
  await choose(dialog, 'Sign-in', 'Portal Student (portalstudent)')
  await button('Link sign-in').click()
  await dialog.getByText('portalstudent', { exact: true }).waitFor()
  await page.screenshot({ path: '.local/portal-linked.png' })
  await button('Done').click()
  await closed()

  const { tab, press, snap } = parent
  await tab.reload()
  await tab.getByText('Test Learner Rao · Class 5 A').waitFor()
  await tab.getByText('Gates open at 8.').waitFor()
  await snap('overview')
  await press('Attendance')
  await press('Request leave')
  const form = tab.getByRole('dialog')
  await form.getByLabel('First day', { exact: true }).fill('10/03/2027')
  await form.getByLabel('Last day', { exact: true }).fill('09/03/2027')
  await form.getByLabel('Reason').fill('Family wedding')
  await press('Send request')
  await form.getByRole('alert').filter({ hasText: 'last day' }).waitFor()
  await form.getByLabel('Last day', { exact: true }).fill('11/03/2027')
  await snap('leave')
  await press('Send request')
  await form.waitFor({ state: 'hidden' })
  const request = tab.locator('tr').filter({ hasText: 'Family wedding' })
  await request.getByText('Pending').waitFor()
  await snap('attendance')
  await tab.getByRole('button', { name: 'Cancel leave from 10 Mar 2027' }).press('Enter')
  await request.getByText('Cancelled').waitFor()
  // A parent pays online through the sandbox. A failed attempt charges nothing.
  await press('Fees')
  await tab.getByRole('button', { name: /^Pay ₹.* online$/ }).waitFor()
  await tab.getByRole('button', { name: /^Pay ₹.* online$/ }).click()
  const pay = tab.getByRole('dialog')
  await pay.getByText('no money moves').waitFor()
  await snap('sandbox')
  await pay.getByRole('button', { name: 'Make it fail' }).click()
  await pay.getByRole('alert').filter({ hasText: 'Nothing was charged' }).waitFor()
  await pay.getByRole('button', { name: 'Pay (test)' }).click()
  await pay.waitFor({ state: 'hidden' })
  await tab.getByRole('status').filter({ hasText: 'paid' }).waitFor()
  await tab.getByText('Paid online').first().waitFor()
  await tab.getByText('Online payments').waitFor()
  for (const view of ['Overview', 'Attendance', 'Timetable', 'Exams', 'Fees']) {
    await press(view)
    if (view === 'Timetable') {
      await press('Monday')
      await tab.locator('tr').filter({ hasText: 'Mathematics' }).waitFor()
    }
    await tab.setViewportSize({ width: 390, height: 844 })
    // Phones hide other descriptions, but a parent must see whose record this is.
    assert.ok(await tab.getByText('Test Learner Rao · Class 5 A').isVisible())
    assert.ok(
      await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      view + ' overflow',
    )
    await snap(view.toLowerCase() + '-mobile')
    await tab.setViewportSize({ width: 1440, height: 1000 })
    if (!['Overview', 'Attendance'].includes(view)) await snap(view.toLowerCase())
  }
  await tab.getByRole('article', { name: /./ }).first().waitFor()
  await press('Dark theme')
  await snap('fees-dark')

  // A parent writes to the school office. The office replies and the parent is alerted.
  const tabNamed = (name) => tab.getByRole('button', { name: new RegExp('^' + name) })
  await tabNamed('Messages').click()
  await press('New message')
  await form.getByLabel('Subject').fill('Bus pickup')
  await form.getByLabel('Message').fill('Has the morning pickup time changed?')
  await snap('message-new')
  await press('Send message')
  await form.waitFor({ state: 'hidden' })
  await tab.getByRole('heading', { name: 'Bus pickup' }).waitFor()
  await snap('messages')

  await button('Family messages').click()
  await page.getByRole('heading', { name: 'Family messages', exact: true }).waitFor()
  await page.getByRole('button', { name: /Bus pickup/ }).click()
  await page.getByText('Has the morning pickup time changed?').waitFor()
  await page.getByLabel(/^Message to/).fill('No, it is still 7:40.')
  await button('Send').click()
  await page.locator('.request-messages').getByText('No, it is still 7:40.').waitFor()
  await page.screenshot({ path: '.local/family-messages.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Back to conversations').waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: '.local/family-messages-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1440, height: 1000 })

  await button('Notifications').click()
  await page.getByRole('heading', { name: 'Notifications', exact: true }).waitFor()
  await button(/edit Leave decision by Email$/).click()
  await dialog.getByRole('checkbox', { name: 'Send this alert to families' }).click()
  await dialog.getByLabel('Message').fill('Leave for {student}: {status}.')
  await page.screenshot({ path: '.local/notification-template.png' })
  await button('Save template').click()
  await closed()
  await button(/edit Leave decision by Email$/)
    .getByText('On · edited')
    .waitFor()
  await page.getByRole('note').filter({ hasText: 'Email is turned on' }).waitFor()
  await page.screenshot({ path: '.local/notification-templates.png', fullPage: true })
  await button('Delivery log').click()
  // The worker delivers alerts each second, and the log shows what was delivered when it loaded.
  const delivered = page.getByText('New message about Test Learner Rao').first()
  for (let i = 0; i < 10 && !(await delivered.isVisible()); i++) {
    await page.waitForTimeout(1000)
    await page.reload()
    await button('Delivery log').click()
  }
  await delivered.waitFor()
  await page.screenshot({ path: '.local/notification-log.png', fullPage: true })

  await tab.reload()
  await tabNamed('Alerts').click()
  await tab.getByText('New message about Test Learner Rao').waitFor()
  const notices = tab.getByRole('checkbox', { name: 'Notice by In-app' })
  await notices.click()
  await tab.getByRole('checkbox', { name: 'Notice by In-app', checked: false }).waitFor()
  assert.ok(await tab.getByRole('checkbox', { name: 'Notice by SMS' }).isDisabled())
  // Every tick box sits under the name of its channel.
  const offsets = await tab.locator('.preference-table').evaluate((table) => {
    const centre = (el) => {
      const box = el.getBoundingClientRect()
      return box.left + box.width / 2
    }
    const text = (th) => {
      const range = document.createRange()
      range.selectNodeContents(th)
      return range
    }
    const heads = [...table.querySelectorAll('th')].slice(1)
    return [...table.querySelectorAll('tbody tr')].flatMap((row) =>
      [...row.querySelectorAll('.checkbox')].map((box, i) =>
        Math.round(Math.abs(centre(box) - centre(text(heads[i])))),
      ),
    )
  })
  assert.ok(offsets.length && offsets.every((x) => x <= 2), 'Tick boxes off centre: ' + offsets)
  await snap('alerts')
  await press('Mark all read')
  await tab.getByText('You are up to date.').waitFor()
  await tab.setViewportSize({ width: 390, height: 844 })
  assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await snap('alerts-mobile')
  await tab.setViewportSize({ width: 1440, height: 1000 })
  await tabNamed('Messages').click()
  await tab.getByRole('button', { name: /Bus pickup/ }).click()
  await tab.getByText('No, it is still 7:40.').first().waitFor()

  const student = await signIn('portalstudent')
  await student.tab.getByText('Test Learner Rao · Class 5 A').waitFor()
  await student.press('Attendance')
  await student.tab.getByText('Family wedding').waitFor()
  assert.equal(await student.tab.getByRole('button', { name: 'Request leave' }).count(), 0)
  await student.press('Fees')
  await student.tab.getByText('Paid online').first().waitFor()
  assert.equal(await student.tab.getByRole('button', { name: /online$/ }).count(), 0)
  await student.tab.close()

  // Unlinking takes effect on the next request.
  await button('Students').click()
  await openStudent()
  await dialog.getByRole('button', { name: 'Unlink sign-in', exact: true }).click()
  await dialog.getByText('Sign-in unlinked').waitFor()
  await button('Done').click()
  await closed()
  await tab.reload()
  await tab.getByText('No student is linked to your sign-in yet.').waitFor()
  await tab.close()
}
