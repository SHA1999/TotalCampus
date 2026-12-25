import assert from 'node:assert/strict'
import { student, section, teacher } from './data.mjs'

async function erp(openTab, page) {
  const tab = await openTab()
  await tab.app('ERP')
  await tab.open(page)
  return tab
}

export default function schoolDayUseCases(useCase) {
  useCase('SD-01', 'Add the subjects and rooms the school uses', async ({ openTab }) => {
    const { page, dialog, press, button, closed, alert, row } = await erp(openTab, 'Timetable')
    await page.getByText('Add a subject first', { exact: false }).waitFor()
    await press('Subjects')
    await button('New subject').press('Enter')
    await dialog.getByLabel('Subject name').fill('Mathematics')
    await press('Save subject')
    await closed()
    await press('New subject')
    await dialog.getByLabel('Subject name').fill('mathematics')
    await press('Save subject')
    await alert('already a subject')
    await page.keyboard.press('Escape')
    await closed()
    await press('Rooms')
    await press('New room')
    await dialog.getByLabel('Room name').fill('Science lab')
    await press('Save room')
    await closed()
    await row('Science lab').waitFor()
  })

  useCase('SD-02', 'Build the weekly timetable and view a teacher’s week', async ({ openTab }) => {
    const { page, dialog, press, button, choose, closed } = await erp(openTab, 'Timetable')
    await press('Week')
    await button('Add lesson, Monday period 1').press('Enter')
    await choose(dialog, 'Teacher', teacher)
    await choose(dialog, 'Room', 'Science lab')
    await press('Save lesson')
    await closed()
    await button('Edit Mathematics, Monday period 1').waitFor()
    await choose(page, 'Class or teacher', 'Teacher · ' + teacher)
    await page.getByRole('heading', { name: teacher, exact: true }).waitFor()
    await page.locator('.timetable-grid').getByText(section).waitFor()
  })

  useCase('SD-03', 'Set the school day, working days and holidays', async ({ openTab }) => {
    const { page, dialog, press, closed, alert, row } = await erp(openTab, 'Timetable')
    await press('School day')
    await press('Edit school day')
    // The suite runs on any weekday, so every day becomes a working day.
    await dialog.getByRole('checkbox', { name: 'Sunday' }).check()
    const second = dialog.getByRole('group', { name: 'Period 2' })
    await second.getByLabel('Start time', { exact: true }).fill('09:30')
    await press('Save school day')
    await alert('Period 2 must start')
    await second.getByLabel('Start time', { exact: true }).fill('09:45')
    await press('Save school day')
    await closed()
    await page.getByText('09:45–10:20').waitFor()
    await press('Add holiday')
    await dialog.getByLabel('Holiday name').fill('Founders day')
    await dialog.getByLabel('Holiday date', { exact: true }).fill('2030-01-01')
    await press('Save holiday')
    await closed()
    await row('Founders day').waitFor()
    await press('Remove Founders day')
    await page.getByText('No holidays added yet.').waitFor()
  })

  useCase('SD-04', 'Give a section its class teacher', async ({ openTab }) => {
    const { dialog, press, choose, closed, row } = await erp(openTab, 'Timetable')
    await press('Class teachers')
    await press('Change teacher for ' + section)
    await choose(dialog, 'Class teacher', teacher)
    await press('Save class teacher')
    await closed()
    await row(section).getByText(teacher).waitFor()
  })

  useCase('SD-05', 'Record and approve a student’s leave', async ({ openTab }) => {
    const { page, dialog, press, button, choose, closed } = await erp(openTab, 'Attendance')
    await press('Leave')
    await press('Record leave')
    await press('Save leave')
    assert.equal(await dialog.count(), 1)
    await choose(dialog, 'Student')
    await dialog.getByLabel('Reason').fill('Family function')
    await press('Save leave')
    await closed()
    // On a slow connection the button says what happens, and a second press does nothing.
    let sent = 0
    await page.route(/\/api\/erp\/leave\/[0-9a-f-]{36}$/, async (route) => {
      sent++
      await new Promise((done) => setTimeout(done, 900))
      await route.continue()
    })
    const approve = button('Approve leave for ' + student)
    await approve.click()
    await approve.getByText('Approving…').waitFor()
    assert.ok(await approve.isDisabled())
    await approve.click({ force: true })
    await page.locator('.saving-bar').waitFor()
    await button('Cancel leave for ' + student).waitFor()
    assert.equal(sent, 1)
    await page.locator('.saving-bar').waitFor({ state: 'detached' })
  })

  useCase('SD-06', 'Take the daily attendance register', async ({ openTab }) => {
    const { page, press, button, confirm } = await erp(openTab, 'Attendance')
    await press('Register')
    await button('Take attendance for ' + section).press('Enter')
    // Approved leave is filled in already.
    await page.getByText('Approved leave', { exact: true }).waitFor()
    assert.ok(await page.getByRole('radio', { name: 'Leave' }).isChecked())
    await page.getByRole('radio', { name: 'Leave' }).focus()
    await page.keyboard.press('ArrowLeft')
    assert.ok(await page.getByRole('radio', { name: 'Half day' }).isChecked())
    // Leaving with unsaved marks asks first.
    await press('← All sections')
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await press('Save attendance')
    await button('Open register for ' + section).waitFor()
    await page.getByText('1 of 3 sections marked').waitFor()
  })

  useCase('SD-07', 'Check each student’s attendance percentage', async ({ openTab }) => {
    const { press, row } = await erp(openTab, 'Attendance')
    await press('Summary')
    await row(student).getByText('50%').waitFor()
  })
}
