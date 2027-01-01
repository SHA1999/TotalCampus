import assert from 'node:assert/strict'
import { lead, student, sibling, portrait } from './data.mjs'

async function students(openTab, options) {
  const tab = await openTab(options)
  await tab.app('ERP')
  await tab.open('Students')
  await tab.page.getByText('Class 5 Foundations').first().waitFor()
  return tab
}
const classmate = 'Neha Shah'
// The suggestion waits for the section's roll numbers to load.
async function suggests(field, value) {
  for (let i = 0; i < 50 && (await field.inputValue()) !== value; i++)
    await new Promise((done) => setTimeout(done, 100))
  assert.equal(await field.inputValue(), value)
}
// The names can't be pressed while the page refreshes, and a key press does not wait for that.
const record = async (tab, name) => {
  const student = tab.button('Open student record for ' + name)
  await student.click({ trial: true })
  await student.press('Enter')
}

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
    await aunt.waitFor()
    await press('Done')
    await record(tab, sibling)
    await press('Link existing guardian')
    await press('Link guardian')
    await tab.alert('')
    // The office searches by the brother, whose family it knows.
    await dialog.getByLabel('Find by guardian').fill('Tejas')
    await tab.choose(dialog, 'Guardian', 'Demo Aunt · 9000000002 · ' + student)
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
    // Nothing is filled in until a section is chosen. An empty section starts at 1.
    const roll = dialog.getByLabel('Roll number')
    assert.equal(await roll.inputValue(), '')
    await choose(dialog, 'Section')
    await suggests(roll, '1')
    await roll.fill('7')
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
    const { page, dialog, press, app, open, row, closed } = await openTab()
    // The address of the page that only listed admission fees.
    await app('ERP')
    await page.goto(new URL('/erp/fees', page.url()).href)
    await page.waitForURL('**/erp/billing')
    await open('Fee billing')
    await page.getByLabel('Search', { exact: true }).fill('Fernandes')
    await page.getByText('Showing 1–1 of 1').waitFor()
    await row('Fernandes')
      .getByRole('button', { name: /^Open bill/ })
      .click()
    await press('Record payment')
    assert.equal(await dialog.getByLabel('Amount').inputValue(), '2500')
    await press('Save payment')
    await dialog.getByText('Paid', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await closed()
    await row('Fernandes').getByText('Paid', { exact: true }).waitFor()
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

  async function createSection({ press, dialog, choose, closed }, grade, name, seats) {
    await press('Create section')
    await dialog.getByLabel('Academic year').fill('2026')
    await choose(dialog, 'Class', 'Class ' + grade)
    await dialog.getByLabel('Section name').fill(name)
    await dialog.getByLabel('Capacity').fill(seats)
    await dialog.getByRole('button', { name: 'Create section' }).click()
    await closed()
  }
  async function deleteSection({ press, confirm, closed }) {
    await press('Details')
    await press('Delete section')
    await confirm.getByRole('button', { name: 'Delete section' }).click()
    await closed()
  }
  const manage = ({ page }, name) =>
    page.getByRole('button', { name: new RegExp('^Manage section Class ' + name) })

  useCase('STU-08', 'Rename a section and change its seats', async ({ openTab }) => {
    const tab = await students(openTab)
    const { page, dialog, press, alert } = tab
    await createSection(tab, 5, 'RSE', '1')
    await manage(tab, '5 · RSE').click()
    await press('Details')
    await dialog.getByLabel('Section name').fill('A')
    await press('Save section')
    await alert('This class already has a section with that name for this academic year.')
    await dialog.getByLabel('Section name').fill('Rose')
    await dialog.getByLabel('Capacity').fill('20')
    await press('Save section')
    await dialog.getByRole('heading', { name: /Class 5 · ROSE/ }).waitFor()
    await page.reload()
    await page
      .getByRole('button', { name: /View students in Class 5 · ROSE.*20 seats available/ })
      .waitFor()
    await manage(tab, '5 · ROSE').click()
    await deleteSection(tab)
    await manage(tab, '5 · ROSE').waitFor({ state: 'detached' })
  })

  useCase('STU-09', 'Fill a section, move students and empty it again', async ({ openTab }) => {
    const tab = await students(openTab)
    const { page, dialog, press, choose, closed, confirm } = tab
    await createSection(tab, 10, 'ROSE', '20')
    await createSection(tab, 10, 'LILY', '5')
    await manage(tab, '10 · ROSE').click()
    await press('Add students')
    await dialog.getByLabel('Select everyone').click()
    await press('Add 2 students')
    await dialog.getByText('Roll no. 2', { exact: false }).waitFor()
    await press('Details')
    assert.ok(await dialog.getByRole('button', { name: 'Delete section' }).isDisabled())
    await press('Students')
    await dialog.getByLabel('Select everyone').click()
    await choose(dialog, 'Move to section', 'Section LILY · 5 free seats')
    await dialog.getByRole('button', { name: 'Move', exact: true }).click()
    await dialog.getByText('No students in this section yet.').waitFor()
    await deleteSection(tab)

    // Editing one roll number returns to the section.
    await manage(tab, '10 · LILY').click()
    await dialog.getByRole('button', { name: 'Edit roll number of ' + sibling }).click()
    await dialog.getByLabel('Roll number').fill('15')
    await press('Save placement')
    await dialog.getByText('Roll no. 15', { exact: false }).waitFor()
    // The section lists its students by roll number.
    assert.equal(await dialog.locator('.section-list strong').last().innerText(), sibling)

    // A returning student is offered the number after the highest, not the gap below it.
    await dialog.getByLabel('Select ' + classmate).click()
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
    await confirm.getByRole('button', { name: 'Remove from section' }).click()
    await dialog.getByText(classmate).waitFor({ state: 'detached' })
    await page.keyboard.press('Escape')
    await closed()
    await tab.row(classmate).getByRole('button', { name: 'Assign placement' }).click()
    const roll = dialog.getByLabel('Roll number')
    await choose(dialog, 'Section')
    await suggests(roll, '16')
    await roll.fill('15')
    await dialog
      .getByText('This roll number is already in use in the section.', { exact: false })
      .waitFor()
    assert.ok(await dialog.getByRole('button', { name: 'Save placement' }).isDisabled())
    await roll.fill('16')
    await press('Save placement')
    await closed()
    // Moving to another section keeps a number that is free there.
    await createSection(tab, 10, 'IRIS', '5')
    await tab.row(classmate).getByRole('button', { name: 'Edit placement' }).click()
    await choose(dialog, 'Section', 'IRIS · 2026–27 · 5 seats available')
    await suggests(roll, '16')
    await press('Cancel')
    await closed()
    await manage(tab, '10 · IRIS').click()
    await deleteSection(tab)
    await manage(tab, '10 · LILY').click()
    await dialog.getByText('Roll no. 16', { exact: false }).waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await dialog.getByLabel('Select everyone').click()
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await page.setViewportSize({ width: 1440, height: 1000 })
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
    await confirm.getByRole('button', { name: 'Remove from section' }).click()
    await dialog.getByText('No students in this section yet.').waitFor()
    await deleteSection(tab)
    await manage(tab, '10 · LILY').waitFor({ state: 'detached' })
    await tab.row(sibling).getByText('Pending placement').waitFor()
    assert.equal(await page.getByRole('dialog').count(), 0)
    await closed()
  })

  useCase('STU-10', 'Run a preschool class beside the school', async ({ openTab }) => {
    const tab = await students(openTab)
    const { page, dialog, choose } = tab
    // The class picked in the filter is already chosen in the new section.
    await choose(page, 'Filter class', 'LKG')
    await page.getByRole('button', { name: 'Create section' }).click()
    assert.match(await dialog.getByRole('combobox', { name: 'Class' }).innerText(), /^LKG/)
    await dialog.getByLabel('Academic year').fill('2026')
    await dialog.getByLabel('Section name').fill('Bees')
    await dialog.getByLabel('Capacity').fill('15')
    await dialog.getByRole('button', { name: 'Create section' }).click()
    await tab.closed()
    await page.getByRole('button', { name: /View students in LKG · BEES.*15 seats/ }).waitFor()
    await page.getByRole('button', { name: /^Manage section LKG · BEES/ }).click()
    await dialog.getByRole('heading', { name: /LKG · BEES/ }).waitFor()
    await deleteSection(tab)
  })

  useCase('STU-11', 'Move a class to the next academic year', async ({ openTab }) => {
    const tab = await students(openTab)
    const { page, dialog, press, choose, closed, alert } = tab
    // Two students who are already at the school come in from a spreadsheet, without a fee.
    await press('Import students')
    await dialog.getByLabel('CSV file').setInputFiles({
      name: 'class11.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'student,birthDate,grade,guardian,relationship,phone,email\n' +
          'Ravi Iyer,2010-02-14,11,Uma Iyer,Mother,9811180001,\n' +
          'Zoya Khan,2010-06-02,11,Imran Khan,Father,9811180002,\n',
      ),
    })
    await press('Import 2 students')
    await closed()
    await page.getByText('2 students imported').waitFor()
    await createSection(tab, 11, 'OLD', '10')
    await manage(tab, '11 · OLD').click()
    await press('Add students')
    await dialog.getByLabel('Select everyone').click()
    await press('Add 2 students')
    await dialog.getByText('Roll no. 2', { exact: false }).waitFor()
    await dialog.getByLabel('Select everyone').click()
    await press('Next year')
    // Next year has no Class 12 yet. Its section is made without losing the chosen students.
    await dialog.getByText('Class 12 has no section for 2027–28 yet.', { exact: false }).waitFor()
    await press('Create section')
    assert.equal(await dialog.getByLabel('Academic year').inputValue(), '2027')
    await dialog.getByLabel('Section name').fill('NEW')
    await dialog.getByLabel('Capacity').fill('1')
    await press('Create section')
    await choose(dialog, 'Section', 'NEW · 2027–28 · 1 free seat')
    await alert('1 free seat, and you chose 2 students')
    assert.ok(await dialog.getByRole('button', { name: 'Move 2 students' }).isDisabled())
    await press('Back to the section')
    await dialog.getByLabel('Select Ravi Iyer').click()
    await press('Next year')
    await choose(dialog, 'Section', 'NEW · 2027–28 · 1 free seat')
    await page.setViewportSize({ width: 390, height: 844 })
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await page.setViewportSize({ width: 1440, height: 1000 })
    await press('Move 1 student')
    await page.getByText('1 student moved to Class 12 NEW, 2027–28').waitFor()
    await dialog.getByText('Zoya Khan').waitFor()
    assert.equal(await dialog.getByText('Ravi Iyer').count(), 0)
    // Zoya needs another year in Class 11.
    await dialog.getByLabel('Select Zoya Khan').click()
    await press('Next year')
    await choose(dialog, 'Next year they', 'Repeat Class 11')
    await dialog.getByText('Class 11 has no section for 2027–28 yet.', { exact: false }).waitFor()
    await press('Cancel')
    await page.keyboard.press('Escape')
    await closed()
    await page.reload()
    await tab.row('Ravi Iyer').getByText('Class 12', { exact: true }).waitFor()
  })

  useCase('STU-12', 'Import students with the numbers they already have', async ({ openTab }) => {
    const tab = await students(openTab)
    const { page, dialog, press, choose, closed } = tab
    await createSection(tab, 8, 'IRIS', '5')
    const file = (rows) => ({
      name: 'class8.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'student,birthDate,grade,guardian,phone,Admission No,section,roll,gender,Blood Group,address,category,medicalNotes\n' +
          rows,
      ),
    })
    const meera =
      'Meera Pillai,2013-02-14,8,Anil Pillai,9811190001,2021/145,Iris,7,Female,B+,9 Park Lane,OBC,Uses an inhaler\n'
    await press('Import students')
    await dialog
      .getByLabel('CSV file')
      .setInputFiles(
        file(meera + 'Kabir Das,2013-06-02,8,Leela Das,9811190002,2021/146,Rose,,,,,,\n'),
      )
    await dialog.getByText('Class 8 has no section Rose this academic year').waitFor()
    await dialog
      .getByLabel('CSV file')
      .setInputFiles(
        file(meera + 'Kabir Das,2013-06-02,8,Leela Das,9811190002,2021/146,Iris,,,,,,\n'),
      )
    await press('Import 2 students')
    await closed()
    await page.getByText('2 students imported').waitFor()
    await tab.row('Meera Pillai').getByText('2021/145').waitFor()
    await tab.row('Kabir Das').getByText('IRIS', { exact: false }).first().waitFor()
    // The office finds the number again and corrects the details.
    await record(tab, 'Meera Pillai')
    await dialog.getByText('Uses an inhaler').waitFor()
    await press('Edit student details')
    assert.equal(await dialog.getByLabel('Admission number').inputValue(), '2021/145')
    await choose(dialog, 'Blood group', 'O+')
    await dialog.getByLabel('Admission number').fill('2021/146')
    await press('Save student details')
    await dialog.getByText('Another student has admission number 2021/146.').waitFor()
    await dialog.getByLabel('Admission number').fill('2021/147')
    await press('Save student details')
    await dialog.locator('dd', { hasText: 'O+' }).waitFor()
    await press('Done')
    await closed()
    await tab.row('Meera Pillai').getByText('2021/147').waitFor()
  })
}
