import assert from 'node:assert/strict'
import { lead, student, sibling, portrait } from './data.mjs'

async function students(openTab, options) {
  const tab = await openTab(options)
  await tab.app('ERP')
  await tab.open('Students')
  await tab.page.getByText('Class 5 Foundations').first().waitFor()
  return tab
}
const record = (tab, name) => tab.button('Open student record for ' + name).press('Enter')

export default function studentUseCases(useCase) {
  useCase('STU-01', 'Correct a student’s name and date of birth', async ({ openTab }) => {
    const tab = await students(openTab)
    const { page, dialog, press } = tab
    await record(tab, lead.student)
    await dialog.getByText(lead.updatedEmail, { exact: true }).waitFor()
    await press('Edit student details')
    await dialog.getByLabel('Student name').fill(student)
    await dialog.getByLabel('Date of birth', { exact: true }).fill('04/02/2015')
    await press('Save student details')
    await dialog.getByText(student, { exact: true }).waitFor()
    await press('Done')
    await page.reload()
    await record(tab, student)
    await press('Edit student details')
    assert.equal(
      await dialog.getByLabel('Date of birth', { exact: true }).inputValue(),
      '04/02/2015',
    )
  })

  useCase('STU-02', 'Verify a guardian and add another one', async ({ openTab }) => {
    const tab = await students(openTab)
    const { dialog, press } = tab
    await record(tab, student)
    await press('Verify guardian')
    await tab.button('Revoke verification').waitFor()
    await press('Add guardian')
    await dialog.getByLabel('Guardian name').fill('Demo Aunt')
    await dialog.getByLabel('Mobile number').fill('9000000002')
    await dialog.getByLabel('Relationship').fill('Aunt')
    await press('Add guardian')
    const aunt = dialog.getByRole('article').filter({ hasText: 'Demo Aunt' })
    await aunt.getByText('Pending', { exact: true }).waitFor()
  })

  useCase('STU-03', 'Link a sibling to a guardian already on file', async ({ openTab }) => {
    const tab = await students(openTab)
    const { dialog, press, page } = tab
    await record(tab, student)
    const aunt = dialog.getByRole('article').filter({ hasText: 'Demo Aunt' })
    const guardianId = await aunt.locator('code').innerText()
    await press('Done')
    await record(tab, sibling)
    await press('Link existing guardian')
    await dialog.getByLabel('Guardian ID').fill(guardianId)
    await dialog.getByLabel('Relationship').fill('Mother')
    await press('Link guardian')
    await aunt.getByText('Linked to 2 students').waitFor()
    await aunt.getByRole('button', { name: 'Verify guardian' }).click()
    await aunt.getByRole('button', { name: 'Revoke verification' }).click()
    await aunt.getByRole('button', { name: 'Restore guardian' }).waitFor()
    await press('Done')
    assert.equal(await page.getByRole('dialog').count(), 0)
  })

  useCase('STU-04', 'Create a class section with a seat limit', async ({ openTab }) => {
    const { dialog, press, choose, closed, alert, page } = await students(openTab)
    await press('Create section')
    // The hint under one field must not push the field beside it down.
    const year = await dialog.getByLabel('Academic year').boundingBox()
    const grade = await dialog.getByRole('combobox', { name: 'Class' }).boundingBox()
    assert.ok(Math.abs(year.y - grade.y) < 1, 'Fields in one row start at different heights')
    await dialog.getByLabel('Academic year').fill('99')
    await dialog.getByRole('button', { name: 'Create section' }).click()
    await alert('Academic year must be between 2000 and 2100.')
    await dialog.getByLabel('Academic year').fill('2026')
    await choose(dialog, 'Class', 'Class 5')
    await dialog.getByLabel('Capacity').fill('2')
    await dialog.getByLabel('Section name').fill('A?')
    await dialog.getByRole('button', { name: 'Create section' }).click()
    await alert('')
    await dialog.getByLabel('Section name').fill('A')
    await dialog.getByRole('button', { name: 'Create section' }).click()
    await closed()
    await page.getByRole('button', { name: /View students in Class 5 · A/ }).waitFor()
  })

  useCase('STU-05', 'Place a student in a section with a roll number', async ({ openTab }) => {
    const { page, dialog, press, choose, closed, row } = await students(openTab)
    const pupil = row('Fernandes')
    await pupil.getByRole('button', { name: 'Assign placement' }).press('Enter')
    await choose(dialog, 'Section')
    await dialog.getByLabel('Roll number').fill('7')
    await press('Save placement')
    await closed()
    await page.reload()
    await pupil.getByRole('button', { name: 'Edit placement' }).click()
    assert.equal(await dialog.getByLabel('Roll number').inputValue(), '7')
    await dialog.getByLabel('Roll number').fill('8')
    await press('Save placement')
    await closed()
    await pupil.getByText('Placed', { exact: true }).waitFor()
    await choose(page, 'Filter section', 'Pending placement')
    assert.equal(await pupil.count(), 0)
    await page.getByRole('button', { name: /View students in Class 5 · A/ }).click()
    await pupil.waitFor()
    assert.equal(await page.locator('tbody tr').count(), 1)
  })

  useCase('STU-06', 'Record a payment for the admission fee', async ({ openTab }) => {
    const { page, press, app, open, row } = await openTab()
    await app('ERP')
    await open('Fees')
    await row('Fernandes').getByRole('button', { name: 'Record payment' }).click()
    await press('Confirm payment')
    await row('Fernandes').getByText('Paid').waitFor()
    await page.getByText('₹2,500', { exact: true }).first().waitFor()
  })

  useCase('STU-07', 'Add a photo to a student record', async ({ openTab }) => {
    const tab = await students(openTab)
    const { page, dialog, press, open, closed, savePhoto } = tab
    await record(tab, student)
    await dialog.getByRole('button', { name: 'Add a photo of ' + student }).click()
    await savePhoto(await portrait(page, '#7c3aed'))
    await dialog.getByRole('button', { name: 'Change photo of ' + student }).waitFor()
    await press('Done')
    await closed()
    await tab.row(student).locator('.avatar img').waitFor()
    await page.reload()
    await tab.row(student).locator('.avatar img').waitFor()
    await open('Certificates')
    await tab.row(student).locator('.avatar img').waitFor()
    await press('ID cards')
    await tab.choose(page, 'Class', 'Class 5 A')
    await page.locator('.id-photo img').first().waitFor()
  })
}
