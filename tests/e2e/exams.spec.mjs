import assert from 'node:assert/strict'
import { student } from './data.mjs'

async function exams(openTab) {
  const tab = await openTab()
  await tab.app('ERP')
  await tab.open('Exams')
  return tab
}
const marksButton = 'Marks for Mathematics, section A'

export default function examUseCases(useCase) {
  useCase('EX-01', 'Create an exam and add a paper', async ({ openTab }) => {
    const { page, dialog, press, button, closed, alert } = await exams(openTab)
    await page.getByText('No exams yet this year.').waitFor()
    await button('New exam').press('Enter')
    await dialog.getByLabel('Exam name').fill('Half yearly')
    await press('Create exam')
    await closed()
    await page.getByText('No papers yet.').waitFor()
    await press('Add paper')
    await dialog.getByLabel('Pass mark').fill('90')
    await press('Save paper')
    await alert('pass mark')
    await dialog.getByLabel('Pass mark').fill('27')
    await press('Save paper')
    await closed()
    await button(marksButton).waitFor()
  })

  useCase('EX-02', 'Enter marks for a section', async ({ openTab }) => {
    const { page, press, button, confirm, alert, row } = await exams(openTab)
    await row('Half yearly').getByText('Open').click()
    await press('Results')
    await page.getByText('1 mark is still missing', { exact: false }).waitFor()
    assert.ok(await button('Publish').isDisabled())
    await press('← Half yearly')
    await button(marksButton).press('Enter')
    const marks = page.getByLabel('Marks for ' + student)
    await marks.fill('81')
    await press('Save marks')
    await alert('more than 80', page)
    await marks.fill('64.5')
    await page.getByText('Every student is entered').waitFor()
    await press('← Half yearly')
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await press('Save marks')
    await button(marksButton).getByText('A · 1 of 1').waitFor()
  })

  useCase('EX-03', 'Publish results and print a report card', async ({ openTab }) => {
    const { page, press, button, confirm, printed, row } = await exams(openTab)
    await row('Half yearly').getByText('Open').click()
    await press('Results')
    await press('Publish')
    await confirm.getByRole('button', { name: 'Publish' }).click()
    await page.getByRole('heading', { name: 'Report cards', exact: true }).waitFor()
    await page.getByText('80.6%').waitFor()
    await printed(() => button('Print report card for ' + student).click(), '64.5')
    // Published marks are locked.
    await press('← Half yearly')
    await button(marksButton).click()
    await page.getByText('The results are published.', { exact: false }).waitFor()
    assert.ok(await page.getByLabel('Marks for ' + student).isDisabled())
  })

  useCase('EX-04', 'Review the grade scale', async ({ openTab }) => {
    const { page, dialog, press, closed, alert } = await exams(openTab)
    await press('Grades')
    await page.getByRole('region', { name: 'Grades' }).getByText('A1', { exact: true }).waitFor()
    await press('Edit grades')
    await dialog.getByRole('group', { name: 'Grade 8' }).getByLabel('From').fill('5')
    await press('Save grades')
    await alert('start at 0%')
    await page.keyboard.press('Escape')
    await closed()
  })
}
