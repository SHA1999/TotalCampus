import assert from 'node:assert/strict'
import { addLearningDemo, logins } from '../../tools/learning-demo.mjs'
import { password } from './harness.mjs'

// Signs in to LMS in a new tab.
async function lms(openTab, login) {
  const tab = await openTab()
  await tab.signIn(login)
  await tab.app('LMS')
  const view = (name) => tab.page.locator('main .tabs').getByText(name, { exact: true }).click()
  const follow = (name) => tab.page.getByRole('link', { name, exact: true }).click()
  const openClass = async (subject) => {
    await tab.page.locator('.lms-card').filter({ hasText: subject }).press('Enter')
  }
  return { ...tab, view, follow, openClass }
}

export default function learningUseCases(useCase) {
  useCase('LMS-01', 'Try the sample lesson for a newly admitted student', async ({ openTab }) => {
    const { page, dialog, press, app, open, alert } = await openTab()
    await app('LMS')
    await open('Learning')
    const learner = page.locator('tr').filter({ hasText: 'Fernandes' })
    await learner.getByText('Class 5 Foundations').waitFor()
    await learner.getByRole('button', { name: 'Open lesson' }).click()
    await dialog.getByLabel('Your answer').fill('8')
    await press('Check answer')
    await alert('')
    await dialog.getByLabel('Your answer').fill('7')
    await press('Check answer')
    await dialog.getByText('Lesson completed').waitFor()
    await press('Done')
    await learner.getByText('Completed').waitFor()
  })

  useCase(
    'LMS-02',
    'See today’s lectures and work to mark as a teacher',
    async ({ openTab, call }) => {
      // Adds Class 7 LMS with a teacher, two students and a parent. A second run adds nothing.
      assert.equal((await addLearningDemo(call)).added, true)
      assert.equal((await addLearningDemo(call)).added, false)
      const { page, heading } = await lms(openTab, logins.teacher)
      await heading('Classes')
      await page.getByRole('region', { name: 'Lecture now' }).waitFor()
      assert.equal(await page.locator('.lms-card').count(), 2)
      await page.getByRole('region', { name: 'Work to mark' }).getByText('1 answer').waitFor()
    },
  )

  useCase('LMS-03', 'Plan next week’s lecture as a teacher', async ({ openTab }) => {
    const { page, dialog, press, heading, closed, openClass } = await lms(openTab, logins.teacher)
    await openClass('Science')
    await heading('Science, Class 7 LMS')
    await page.getByText('Bring a torch and a ruler.').first().waitFor()
    await press('Next week')
    await page
      .getByRole('button', { name: /^Write topic for/ })
      .first()
      .press('Enter')
    await dialog.getByRole('combobox', { name: 'Lesson', exact: true }).click()
    await page.getByRole('option', { name: 'Shadows', exact: true }).click()
    assert.equal(await dialog.getByLabel('Topic', { exact: true }).inputValue(), 'Shadows')
    await press('Save lecture')
    await closed()
    await page.getByText('Lecture saved').waitFor()
  })

  useCase('LMS-04', 'Organise units and lessons as a teacher', async ({ openTab }) => {
    const { page, dialog, press, closed, alert, view, openClass, heading } = await lms(
      openTab,
      logins.teacher,
    )
    await openClass('Science')
    await heading('Science, Class 7 LMS')
    await view('Lessons')
    await press('New unit')
    await press('Save unit')
    assert.equal(await dialog.count(), 1)
    await dialog.getByLabel('Unit title').fill('Sound')
    await press('Save unit')
    await closed()
    await press('Add lesson to Sound')
    await dialog.getByLabel('Lesson title').fill('Echoes')
    await dialog.getByRole('checkbox', { name: 'Show this lesson to students' }).click()
    await press('Save lesson')
    await alert('Add some text, a link or a file')
    await dialog.getByLabel('Video or page link (optional)').fill('example.com')
    await press('Save lesson')
    await alert('starts with https://')
    await dialog.getByLabel('Video or page link (optional)').fill('https://example.com/echo')
    await press('Save lesson')
    await closed()
    await press('Move Sound up')
    await page.getByText('Order saved').waitFor()
    // A unit with lessons cannot be deleted.
    await press('Delete Sound')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete unit' }).click()
    await alert('Delete the lessons', page)
    await press('Read Echoes')
    await dialog.getByRole('link', { name: 'example.com/echo' }).waitFor()
    await press('Close')
  })

  useCase('LMS-05', 'Follow each student’s progress as a teacher', async ({ openTab }) => {
    const { page, view, openClass, heading } = await lms(openTab, logins.teacher)
    await openClass('Science')
    await heading('Science, Class 7 LMS')
    await view('Students')
    await page.locator('tr').filter({ hasText: 'Tanvi Rao' }).getByText('1 of 4').waitFor()
  })

  useCase('LMS-06', 'Set a quiz as a teacher', async ({ openTab }) => {
    const { page, dialog, press, alert, view, openClass, heading } = await lms(
      openTab,
      logins.teacher,
    )
    await openClass('Science')
    await heading('Science, Class 7 LMS')
    await view('Classwork')
    await press('New classwork')
    await dialog.getByLabel('Title').fill('Sound quiz')
    await dialog.getByRole('combobox', { name: 'Type', exact: true }).click()
    await page.getByRole('option', { name: 'Quiz', exact: true }).click()
    const question = dialog.getByRole('group', { name: 'Question 1' })
    await question.getByLabel('Question', { exact: true }).fill('An echo is')
    await question.getByLabel('Option 1', { exact: true }).fill('Reflected sound')
    await question.getByLabel('Option 2', { exact: true }).fill('Reflected sound')
    await press('Save classwork')
    await alert('must be different')
    await question.getByLabel('Option 2', { exact: true }).fill('A bright light')
    await press('Save classwork')
    await heading('Sound quiz')
  })

  useCase('LMS-07', 'Mark an assignment and give feedback as a teacher', async ({ openTab }) => {
    const { page, dialog, press, closed, alert, follow, open, button } = await lms(
      openTab,
      logins.teacher,
    )
    await open('Classwork')
    await press('To mark')
    await follow('Draw a shadow experiment')
    await press('Mark Rehan Gill')
    await dialog.getByLabel('Marks out of 10').fill('11')
    await press('Save marks')
    await alert('more than 10')
    await dialog.getByLabel('Marks out of 10').fill('8.5')
    await dialog.getByLabel('Feedback (optional)').fill('Clear and careful.')
    await press('Save marks')
    await closed()
    await page.getByText('8.5 of 10').waitFor()
    assert.equal(await button('Delete').count(), 0)
  })

  useCase('LMS-08', 'Read lessons and track progress as a student', async ({ openTab }) => {
    const { page, press, view, heading, openClass } = await lms(openTab, logins.student)
    await heading('Subjects')
    await page.getByText('Tanvi Rao · Class 7 LMS').waitFor()
    await page.getByRole('region', { name: 'Work to do' }).getByText('Light check').waitFor()
    await openClass('Science')
    // The first unfinished lesson opens.
    await heading('Shadows')
    await press('Mark as done')
    await page.getByText('2 of 4 lessons finished').waitFor()
    await press('Mark as not done')
    await page.getByText('1 of 4 lessons finished').waitFor()
    await press('Previous')
    await heading('How light travels')
    await view('Lectures')
    await page.getByText('Bring a torch and a ruler.').first().waitFor()
  })

  useCase('LMS-09', 'Take a quiz as a student', async ({ openTab }) => {
    const { page, press, view, follow, heading, openClass, confirm } = await lms(
      openTab,
      logins.student,
    )
    await openClass('Science')
    await heading('Shadows')
    await view('Classwork')
    await follow('Light check')
    await heading('Light check')
    await page.getByRole('radio', { name: 'Curves' }).focus()
    await page.keyboard.press('ArrowDown')
    assert.ok(await page.getByRole('radio', { name: 'Straight lines' }).isChecked())
    await page.getByText('1 of 2 answered').waitFor()
    await press('Hand in')
    await confirm.getByText('1 question left blank').waitFor()
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await page.getByRole('radio', { name: 'A book' }).click()
    await press('Hand in')
    await confirm.getByRole('button', { name: 'Hand in' }).click()
    await heading('5 of 5 marks')
    // Correct answers stay hidden until the due date passes.
    assert.equal(await page.getByText(/Correct answer/).count(), 0)
  })

  useCase('LMS-10', 'Hand in and change an assignment as a student', async ({ openTab }) => {
    const { page, press, view, follow, heading, openClass, alert } = await lms(
      openTab,
      logins.student,
    )
    await openClass('Science')
    await heading('Shadows')
    await view('Classwork')
    await follow('Draw a shadow experiment')
    await press('Hand in')
    await alert('Write an answer, or add a file', page)
    await page.getByRole('textbox', { name: /^Answer/ }).fill('My first try')
    await press('Hand in')
    await press('Change answer')
    await page.getByRole('textbox', { name: /^Answer/ }).fill('A bigger shadow near the torch.')
    await press('Hand in')
    await page.getByText('A bigger shadow near the torch.').waitFor()
  })

  useCase('LMS-11', 'Follow a child’s classwork as a parent', async ({ openTab }) => {
    const { page, button, heading } = await lms(openTab, logins.parent)
    await page.getByText('Tanvi Rao · Class 7 LMS').waitFor()
    await page.getByRole('link', { name: /^Fractions worksheet/ }).click()
    await heading('Fractions worksheet')
    await page.getByText('Tanvi Rao has not handed this in yet.').waitFor()
    assert.equal(await button('Hand in').count(), 0)
    await page.locator('aside nav button').filter({ hasText: 'My classes' }).click()
    await page.locator('.lms-card').filter({ hasText: 'Science' }).click()
    await heading('Shadows')
    assert.equal(await button('Mark as done').count(), 0)
    await page.getByText('Not finished').waitFor()
  })

  useCase('LMS-12', 'Switch between teaching and family views', async ({ openTab, call }) => {
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    const added = await call('crm', admin, {
      action: 'staff',
      login: 'demoboth',
      name: 'Nila Das',
      active: true,
      password,
      role: 'Education User',
      additional: ['Parent'],
    })
    assert.ok(added.status < 300, JSON.stringify(added.data))
    const { page, view } = await lms(openTab, 'demoboth')
    await page.getByText('No classes yet.', { exact: false }).waitFor()
    await view('Family')
    await page.getByText('No student is linked to your sign-in yet.').waitFor()
    await view('Teaching')
    await page.getByText('No classes yet.', { exact: false }).waitFor()
  })
}
