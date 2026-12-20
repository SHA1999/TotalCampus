import assert from 'node:assert/strict'
import { password } from './harness.mjs'
import { student } from './data.mjs'

const people = [
  ['Portal Parent', 'portalparent', 'Parent'],
  ['Portal Student', 'portalstudent', 'Student'],
]
const childLine = student + ' · Class 5 A'

// Signs in a family member in a new tab and opens the portal.
async function family(openTab, login) {
  const tab = await openTab()
  await tab.signIn(login)
  await tab.button('Open Portal').waitFor()
  await tab.app('Portal')
  return tab
}
async function studentRecord(openTab) {
  const tab = await openTab()
  await tab.app('ERP')
  await tab.open('Students')
  await tab.button('Open student record for ' + student).press('Enter')
  return tab
}

export default function portalUseCases(useCase) {
  useCase('POR-01', 'Give a parent and a student their portal sign-ins', async ({ openTab }) => {
    const { page, dialog, press, closed } = await openTab()
    await press('Team access')
    for (const [name, login, role] of people) {
      await press('New member')
      await dialog.getByLabel('Full name').fill(name)
      await dialog.getByLabel('Username').fill(login)
      await dialog.getByLabel('Password').fill(password)
      await dialog.getByRole('checkbox', { name: 'CRM User', exact: true }).click()
      await dialog.getByRole('checkbox', { name: role, exact: true }).click()
      await press('Save team member')
      await closed()
      await page.getByText(name, { exact: true }).waitFor()
    }
    const parent = await family(openTab, 'portalparent')
    await parent.page.getByText('No student is linked to your sign-in yet.').waitFor()
    const erp = await studentRecord(openTab)
    await erp.press('Link sign-in')
    await erp.choose(erp.dialog, 'Sign-in', 'Portal Parent (portalparent)')
    await erp.press('Link sign-in')
    await erp.dialog.getByText('portalparent', { exact: true }).waitFor()
    await erp.press('Link student sign-in')
    await erp.choose(erp.dialog, 'Sign-in', 'Portal Student (portalstudent)')
    await erp.press('Link sign-in')
    await erp.dialog.getByText('portalstudent', { exact: true }).waitFor()
    await parent.page.reload()
    await parent.page.getByText(childLine).waitFor()
  })

  useCase(
    'POR-02',
    'See a child’s overview and school notices as a parent',
    async ({ openTab }) => {
      const { page } = await family(openTab, 'portalparent')
      await page.getByText(childLine).waitFor()
      await page.getByText('Gates open at 8.').waitFor()
    },
  )

  useCase('POR-03', 'Ask for and cancel a child’s leave as a parent', async ({ openTab }) => {
    const { page, press, alert } = await family(openTab, 'portalparent')
    await press('Attendance')
    await press('Request leave')
    const form = page.getByRole('dialog')
    await form.getByLabel('First day', { exact: true }).fill('10/03/2027')
    await form.getByLabel('Last day', { exact: true }).fill('09/03/2027')
    await form.getByLabel('Reason').fill('Family wedding')
    await press('Send request')
    await alert('last day', form)
    await form.getByLabel('Last day', { exact: true }).fill('11/03/2027')
    await press('Send request')
    await form.waitFor({ state: 'hidden' })
    const request = page.locator('tr').filter({ hasText: 'Family wedding' })
    await request.getByText('Pending').waitFor()
    await page.getByRole('button', { name: 'Cancel leave from 10 Mar 2027' }).press('Enter')
    await request.getByText('Cancelled').waitFor()
  })

  useCase('POR-04', 'Check timetable, exam results and fees as a parent', async ({ openTab }) => {
    const { page, press, fits } = await family(openTab, 'portalparent')
    await press('Timetable')
    await press('Monday')
    await page.locator('tr').filter({ hasText: 'Mathematics' }).waitFor()
    await press('Exams')
    await page.getByText('Half yearly').first().waitFor()
    await press('Fees')
    await page.getByText('Term 1').first().waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    // Phones hide other descriptions, but a parent must see whose record this is.
    assert.ok(await page.getByText(childLine).isVisible())
    await fits('Portal fees')
  })

  useCase('POR-05', 'Read their own record as a student', async ({ openTab }) => {
    const { page, press, button } = await family(openTab, 'portalstudent')
    await page.getByText(childLine).waitFor()
    await press('Attendance')
    await page.getByText('Family wedding').waitFor()
    assert.equal(await button('Request leave').count(), 0)
  })
}

// Runs after the family pays online and exchanges messages.
export function portalAccessEnd(useCase) {
  useCase('POR-07', 'Remove a family member’s access', async ({ openTab }) => {
    const parent = await family(openTab, 'portalparent')
    await parent.page.getByText(childLine).waitFor()
    const erp = await studentRecord(openTab)
    await erp.dialog.getByRole('button', { name: 'Unlink sign-in', exact: true }).first().click()
    await erp.dialog.getByText('Sign-in unlinked').waitFor()
    await parent.page.reload()
    await parent.page.getByText('No student is linked to your sign-in yet.').waitFor()
  })
}
