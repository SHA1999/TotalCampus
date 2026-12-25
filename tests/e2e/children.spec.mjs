import assert from 'node:assert/strict'
import { addFamilyDemo, logins } from '../../tools/learning-demo.mjs'
import { origin, password } from './harness.mjs'

// Lakshmi Iyer has two children at the school: Isha in Class 8 and Rohan in Class 5.
async function phone(openTab, view = '') {
  const tab = await openTab({ width: 390, height: 844 })
  const { page, press } = tab
  await page.goto(origin + '/m')
  await page.getByLabel('School code').fill('maple')
  await press('Continue')
  await page.getByLabel('Username').fill(logins.mother)
  await page.getByLabel('Password').fill(password)
  await press('Sign in')
  const menu = page.getByRole('navigation', { name: 'Main' })
  await menu.waitFor()
  if (view) await page.goto(origin + '/m?view=' + view)
  const title = (name) => page.getByRole('heading', { name, level: 1, exact: true }).waitFor()
  // The names in the green header.
  const child = (name) =>
    page.getByRole('group', { name: 'Child' }).last().getByRole('button', { name, exact: true })
  const card = (name) => page.getByRole('region', { name, exact: true })
  const sheet = page.getByRole('dialog')
  return { ...tab, menu, title, child, card, sheet }
}

export default function childrenUseCases(useCase) {
  useCase('FAM-01', 'See all children on one Home', async ({ openTab, call }) => {
    assert.equal((await addFamilyDemo(call)).added, true)
    assert.equal((await addFamilyDemo(call)).added, false)
    const { page, title, child, card, menu, fits } = await phone(openTab)
    await title('Hello Lakshmi')
    await card('Isha today').getByText('Label the parts of a cell').waitFor()
    await card('Rohan today').getByText('Draw your favourite leaf').waitFor()
    await page.getByRole('button', { name: /^Fees due by .*₹5,200/ }).waitFor()
    await fits('Home with two children')
    // The page under this one stays loaded, so the last line is the one on screen.
    const line = (text) => page.getByText(text, { exact: true }).last().waitFor()
    await child('Rohan Iyer').click()
    await page.getByText('Parent of Rohan, Grade 5-LMS').waitFor()
    // A page about one child names it, and switches to the other one without going back to Home.
    await menu.getByRole('button', { name: 'Results' }).click()
    await title('Results')
    await line('Rohan, Grade 5-LMS')
    await child('Isha Iyer').click()
    await line('Isha, Grade 8-LMS')
    await fits('Results of a child')
    // The page and the child stay after a reload.
    await page.reload()
    await line('Isha, Grade 8-LMS')
    await page.goto(origin + '/m')
    await child('All children').click()
    await card('Rohan today').waitFor()
  })

  useCase('FAM-02', 'Ask for leave for two children at once', async ({ openTab }) => {
    const { page, title, sheet, press, child, fits } = await phone(openTab, 'attendance')
    await title('Attendance')
    await press('Ask for leave')
    const who = sheet.getByRole('group', { name: 'Who is away' })
    await who.getByRole('checkbox', { name: 'Isha', checked: true }).waitFor()
    await who.getByRole('checkbox', { name: 'Rohan' }).click()
    await sheet.getByRole('heading', { name: 'Leave for Isha and Rohan' }).waitFor()
    await sheet.getByRole('button', { name: 'Family function' }).click()
    await fits('Leave for two children')
    await sheet.getByRole('button', { name: 'Send request' }).click()
    await sheet.getByText(/^Isha and Rohan, /).waitFor()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await page.getByText('Pending', { exact: true }).waitFor()
    await child('Rohan Iyer').click()
    await page.getByText('Pending', { exact: true }).waitFor()
  })

  useCase('FAM-03', 'Follow the bus of both children', async ({ openTab }) => {
    const { page, title, fits } = await phone(openTab, 'bus')
    await title('School bus')
    // They ride one bus to one stop, so there is one page and no list.
    await page.getByText('Isha and Rohan, morning and afternoon').waitFor()
    await page.getByText('Lake route', { exact: true }).waitFor()
    await fits('Bus of two children')
  })

  useCase('FAM-04', 'Look at both children in the portal and LMS', async ({ openTab }) => {
    const { page, signIn, app, press, choose, fits } = await openTab()
    await signIn(logins.mother)
    await app('Portal')
    await page.getByRole('heading', { name: '₹5,200 to pay for all children' }).waitFor()
    await page.getByRole('region', { name: 'Isha Iyer' }).getByText('1 piece to do').waitFor()
    await press('Open Rohan Iyer')
    await page.getByText(/^Rohan Iyer · Class 5 LMS/).waitFor()
    // LMS opens with the child who was chosen in the portal.
    await page.goto(origin + '/lms/classwork')
    await page.getByText(/^Rohan Iyer · Class 5 LMS/).waitFor()
    await choose(page, 'Student', 'Isha Iyer')
    await page.getByText('Label the parts of a cell').waitFor()
    await page.goto(origin + '/portal')
    await page.getByText(/^Isha Iyer · Class 8 LMS/).waitFor()
    await choose(page, 'Student', 'All children')
    await page.getByRole('region', { name: 'Rohan Iyer' }).waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('Portal with two children')
  })

  useCase('FAM-06', 'Tick who brought homework to school', async ({ openTab }) => {
    const { page, signIn, app, open, press, dialog, fits } = await openTab()
    await signIn(logins.teacher2)
    await app('LMS')
    await open('Classwork')
    await page.getByRole('link', { name: 'Label the parts of a cell' }).click()
    await page.getByText('0 of 1 brought it. Marks are optional.').waitFor()
    await page.getByRole('checkbox', { name: 'Isha Iyer brought it' }).click()
    await page.getByText('1 of 1 brought it. Marks are optional.').waitFor()
    await press('Add marks for Isha Iyer')
    await dialog.getByLabel('Marks out of 10').fill('9')
    await press('Save marks')
    await page.getByText('9 of 10', { exact: true }).waitFor()
    await fits('Homework ticked')

    const parent = await phone(openTab)
    await parent.child('Isha Iyer').click()
    await parent.press('Homework')
    await parent.page.getByText('Isha, 0 to do, 1 done').waitFor()
    await parent.press('Done 1')
    await parent.page.getByText('9 of 10', { exact: true }).waitFor()
  })

  useCase('FAM-07', 'Hand in homework for a small child as a parent', async ({ openTab }) => {
    const { page, title, child, sheet, press, fits } = await phone(openTab)
    await child('Rohan Iyer').click()
    await press('Homework')
    await page.getByText('Rohan, 1 to do, 0 done').waitFor()
    await page.getByText('Draw your favourite leaf').last().click()
    await title('Draw your favourite leaf')
    await page.getByRole('textbox', { name: 'Answer' }).fill('A leaf from the neem tree at home.')
    await fits('Homework handed in by a parent')
    await press('Hand in')
    await sheet.getByText('Handed in', { exact: true }).waitFor()
    await sheet.getByRole('button', { name: 'Back to classwork' }).click()

    const teacher = await openTab()
    await teacher.signIn(logins.teacher2)
    await teacher.app('LMS')
    await teacher.open('Classwork')
    await teacher.page.getByRole('link', { name: 'Draw your favourite leaf' }).click()
    await teacher.page.getByText(/by a parent/).waitFor()
  })

  useCase('FAM-05', 'Pay the fees of both children at once', async ({ openTab }) => {
    const { page, title, card, sheet, fits, press } = await phone(openTab, 'fees')
    await title('Fees')
    await page.getByText('All children, 2 bills to pay').waitFor()
    await card('Rohan').getByRole('checkbox').click()
    await page.getByRole('button', { name: 'Pay ₹3,000' }).waitFor()
    await card('Rohan').getByRole('checkbox').click()
    await fits('Fees of two children')
    await press('Pay ₹5,200')
    await sheet.getByRole('button', { name: 'Pay (test)' }).click()
    await sheet.getByText('Fees for Isha and Rohan.').waitFor()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await page.getByText(/^Isha, Paid online/).waitFor()
    await page.getByText(/^Rohan, Paid online/).waitFor()
    await page.goto(origin + '/m')
    await page.getByRole('button', { name: /Nothing to pay/ }).waitFor()
  })

  useCase('FAM-08', 'Choose which news reaches the phone', async ({ openTab }) => {
    const office = await openTab()
    await office.signIn('staff-maple')
    await office.app('ERP')
    await office.open('Notifications')
    await office.press('Edit Absence by Phone')
    // Every school shows the same words on a locked screen.
    await office.dialog.getByText('“{first} was absent today”').waitFor()
    assert.equal(await office.dialog.getByLabel('Message').count(), 0)
    await office.dialog.getByRole('checkbox', { name: 'Send this alert to families' }).click()
    await office.press('Save template')
    await office.closed()
    await office.button('Edit Absence by Phone').getByText('Off', { exact: true }).waitFor()

    const { page, title, press, sheet, fits } = await phone(openTab, 'alerts')
    await title('Alerts')
    await press('Choose how you hear from school')
    await sheet.getByRole('button', { name: 'Phone', exact: true }).click()
    const near = sheet.getByRole('switch', { name: 'Bus near by Phone' })
    assert.equal(await near.isChecked(), true)
    assert.ok(await sheet.getByRole('switch', { name: 'Absence by Phone' }).isDisabled())
    await fits('How a parent hears from school')
    await near.click()
    await page.reload()
    await press('Choose how you hear from school')
    await sheet.getByRole('button', { name: 'Phone', exact: true }).click()
    assert.equal(await near.isChecked(), false)
  })
}
