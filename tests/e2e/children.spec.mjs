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
    await child('Rohan Iyer').click()
    await page.getByText('Parent of Rohan, Grade 5-LMS').waitFor()
    // A page about one child names it, and switches to the other one without going back to Home.
    await menu.getByRole('button', { name: 'Results' }).click()
    await title('Results')
    await page.getByText('Rohan, Grade 5-LMS').waitFor()
    await child('Isha Iyer').click()
    await page.getByText('Isha, Grade 8-LMS').waitFor()
    await fits('Results of a child')
    // The page and the child stay after a reload.
    await page.reload()
    await page.getByText('Isha, Grade 8-LMS').waitFor()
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
}
