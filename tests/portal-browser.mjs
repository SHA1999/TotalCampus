import assert from 'node:assert/strict'

// Starts and ends in ERP as the Maple Grove administrator. Test Learner Rao has a verified guardian.
export async function portalJourney({ page, button, dialog, choose, switchProduct, openTab }) {
  const password = 'samplepassphrase123'
  const closed = () => dialog.waitFor({ state: 'hidden' })
  await button('Apps').click()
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
    await press('Switch schools')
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
  await openStudent()
  await dialog.getByRole('button', { name: 'Unlink sign-in', exact: true }).click()
  await dialog.getByText('Sign-in unlinked').waitFor()
  await button('Done').click()
  await closed()
  await tab.reload()
  await tab.getByText('No student is linked to your sign-in yet.').waitFor()
  await tab.close()
}
