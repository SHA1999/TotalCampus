import assert from 'node:assert/strict'
import { addLearningDemo, logins, password } from '../tools/learning-demo.mjs'

// Adds the sample class, then uses it as a teacher, a student and a parent.
export async function learningJourney({ api, openTab }) {
  const call = async (path, token, body, method = body ? 'POST' : 'GET') => {
    const res = await fetch(api + '/' + path, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: await res.json() }
  }
  assert.equal((await addLearningDemo(call)).added, true)
  assert.equal((await addLearningDemo(call)).added, false)

  const signIn = async (login) => {
    const tab = await openTab()
    const button = (name) => tab.getByRole('button', { name, exact: true })
    const press = (name) => button(name).click()
    const view = (name) => tab.locator('main .tabs').getByText(name, { exact: true }).click()
    const follow = (name) => tab.getByRole('link', { name, exact: true }).click()
    const heading = (name) => tab.getByRole('heading', { name, exact: true }).waitFor()
    const dialog = tab.getByRole('dialog')
    const closed = () => dialog.waitFor({ state: 'hidden' })
    const loaded = () => tab.locator('.workspace-loading').waitFor({ state: 'detached' })
    const snap = async (name) => {
      await loaded()
      await tab.evaluate(() => document.fonts.ready)
      await tab.screenshot({
        path: '.local/learning-' + name + '.png',
        fullPage: true,
        animations: 'disabled',
      })
    }
    // A narrow phone must not scroll sideways.
    const phone = async (name) => {
      for (const width of [320, 390]) {
        await tab.setViewportSize({ width, height: 844 })
        await loaded()
        assert.ok(
          await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          `${name} overflow at ${width}`,
        )
      }
      await snap(name + '-mobile')
      await tab.setViewportSize({ width: 1440, height: 1000 })
    }
    await press('Switch schools')
    await tab.getByText('Sign in with a username').click()
    await tab.getByLabel('Username').fill(login)
    await tab.getByLabel('Password').fill(password)
    await press('Sign in')
    await press('Open LMS')
    await heading('LMS')
    return { tab, button, view, press, follow, heading, dialog, closed, snap, phone }
  }

  const teacher = await signIn(logins.teacher)
  {
    const { tab, button, view, press, follow, heading, dialog, closed, snap, phone } = teacher
    await heading('Classes')
    await tab.getByRole('region', { name: 'Lecture now' }).waitFor()
    assert.equal(await tab.locator('.lms-card').count(), 2)
    await tab.getByRole('region', { name: 'Work to mark' }).getByText('1 answer').waitFor()
    await snap('teacher')
    await phone('teacher')

    await tab.locator('.lms-card').filter({ hasText: 'Science' }).press('Enter')
    await heading('Science, Class 7 LMS')
    await tab.getByText('Bring a torch and a ruler.').first().waitFor()
    await snap('lectures')
    await phone('lectures')
    await press('Next week')
    const write = tab.getByRole('button', { name: /^Write topic for/ }).first()
    await write.press('Enter')
    await dialog.getByRole('combobox', { name: 'Lesson', exact: true }).click()
    await tab.getByRole('option', { name: 'Shadows', exact: true }).click()
    assert.equal(await dialog.getByLabel('Topic', { exact: true }).inputValue(), 'Shadows')
    await snap('lecture-dialog')
    await press('Save lecture')
    await closed()
    await tab.getByText('Lecture saved').waitFor()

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
    await dialog.getByRole('alert').filter({ hasText: 'Add some text or a link' }).waitFor()
    await dialog.getByLabel('Video or page link (optional)').fill('example.com')
    await press('Save lesson')
    await dialog.getByRole('alert').filter({ hasText: 'starts with https://' }).waitFor()
    await dialog.getByLabel('Video or page link (optional)').fill('https://example.com/echo')
    await snap('lesson-dialog')
    await press('Save lesson')
    await closed()
    await press('Move Sound up')
    await tab.getByText('Order saved').waitFor()
    await press('Delete Sound')
    await tab.getByRole('alertdialog').getByRole('button', { name: 'Delete unit' }).click()
    await tab.getByRole('alert').filter({ hasText: 'Delete the lessons' }).waitFor()
    await press('Read Echoes')
    await dialog.getByRole('link', { name: 'example.com/echo' }).waitFor()
    await press('Close')
    await snap('lessons')
    await phone('lessons')

    await view('Students')
    await tab.locator('tr').filter({ hasText: 'Tanvi Rao' }).getByText('1 of 4').waitFor()
    await snap('students')
    await phone('students')

    await view('Classwork')
    await press('New classwork')
    await dialog.getByLabel('Title').fill('Sound quiz')
    await dialog.getByRole('combobox', { name: 'Type', exact: true }).click()
    await tab.getByRole('option', { name: 'Quiz', exact: true }).click()
    const question = dialog.getByRole('group', { name: 'Question 1' })
    await question.getByLabel('Question', { exact: true }).fill('An echo is')
    await question.getByLabel('Option 1', { exact: true }).fill('Reflected sound')
    await question.getByLabel('Option 2', { exact: true }).fill('Reflected sound')
    await press('Save classwork')
    await dialog.getByRole('alert').filter({ hasText: 'must be different' }).waitFor()
    await question.getByLabel('Option 2', { exact: true }).fill('A bright light')
    await snap('quiz-dialog')
    await tab.setViewportSize({ width: 390, height: 844 })
    await tab.screenshot({ path: '.local/learning-quiz-dialog-mobile.png' })
    await tab.setViewportSize({ width: 1440, height: 1000 })
    await press('Save classwork')
    await heading('Sound quiz')

    await follow('← Classwork')
    await press('To mark')
    await snap('classwork')
    await phone('classwork')
    await follow('Draw a shadow experiment')
    await press('Mark Rehan Gill')
    await dialog.getByLabel('Marks out of 10').fill('11')
    await press('Save marks')
    await dialog.getByRole('alert').filter({ hasText: 'more than 10' }).waitFor()
    await dialog.getByLabel('Marks out of 10').fill('8.5')
    await dialog.getByLabel('Feedback (optional)').fill('Clear and careful.')
    await snap('marking')
    await press('Save marks')
    await closed()
    await tab.getByText('8.5 of 10').waitFor()
    await snap('answers')
    await phone('answers')
    await press('Dark theme')
    await snap('answers-dark')
    await press('Light theme')
    assert.equal(await button('Delete').count(), 0)
  }

  const student = await signIn(logins.student)
  {
    const { tab, view, press, follow, heading, snap, phone } = student
    await heading('Subjects')
    // During the third period the lecture that is on comes first. A weekly holiday has none.
    const school = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
    await tab.clock.setFixedTime(new Date(school + 'T10:45:00+05:30'))
    await tab.reload()
    await heading('Subjects')
    const now = tab.getByRole('region', { name: 'Lecture now' })
    if (await tab.locator('.lms-day li').count()) {
      await now.getByText('30 min left').waitFor()
      assert.equal(await tab.locator('.lms-day li[data-state=Now]').count(), 1)
      await tab.locator('.lms-day').getByText('Next', { exact: true }).waitFor()
    } else await now.getByText('No lectures today').waitFor()
    await tab.getByText('Tanvi Rao · Class 7 LMS').waitFor()
    await tab.getByRole('region', { name: 'Work to do' }).getByText('Light check').waitFor()
    await snap('student')
    await phone('student')
    await press('Dark theme')
    await snap('student-dark')
    await press('Light theme')

    await tab.locator('.lms-card').filter({ hasText: 'Science' }).press('Enter')
    // The first unfinished lesson opens.
    await heading('Shadows')
    await snap('reader')
    await phone('reader')
    await press('Mark as done')
    await tab.getByText('2 of 4 lessons finished').waitFor()
    await press('Mark as not done')
    await tab.getByText('1 of 4 lessons finished').waitFor()
    await press('Previous')
    await heading('How light travels')
    await view('Lectures')
    await tab.getByText('Bring a torch and a ruler.').first().waitFor()
    await snap('student-lectures')

    await view('Classwork')
    await tab.getByRole('region', { name: 'Classwork' }).waitFor()
    await follow('Light check')
    await heading('Light check')
    await tab.getByRole('radio', { name: 'Curves' }).focus()
    await tab.keyboard.press('ArrowDown')
    assert.ok(await tab.getByRole('radio', { name: 'Straight lines' }).isChecked())
    await tab.getByText('1 of 2 answered').waitFor()
    await snap('quiz')
    await phone('quiz')
    await press('Hand in')
    const sure = tab.getByRole('alertdialog')
    await sure.getByText('1 question left blank').waitFor()
    await sure.getByRole('button', { name: 'Cancel' }).click()
    await tab.getByRole('radio', { name: 'A book' }).click()
    await press('Hand in')
    await sure.getByRole('button', { name: 'Hand in' }).click()
    await heading('5 of 5 marks')
    assert.equal(await tab.getByText(/Correct answer/).count(), 0)
    await snap('quiz-result')

    await follow('← Classwork')
    await follow('Draw a shadow experiment')
    await press('Hand in')
    await tab.getByRole('alert').filter({ hasText: 'Write an answer or add a link' }).waitFor()
    await tab.getByRole('textbox', { name: /^Answer/ }).fill('My first try')
    await press('Hand in')
    await press('Change answer')
    await tab.getByRole('textbox', { name: /^Answer/ }).fill('A bigger shadow near the torch.')
    await press('Hand in')
    await tab.getByText('A bigger shadow near the torch.').waitFor()
    await snap('assignment')
    await phone('assignment')
    await follow('← Classwork')
    await press('Done')
    await tab.getByText('Light check').waitFor()
    await snap('student-classwork')
    await phone('student-classwork')
  }

  const parent = await signIn(logins.parent)
  {
    const { tab, button, heading, snap } = parent
    await tab.getByText('Tanvi Rao · Class 7 LMS').waitFor()
    await tab.getByRole('link', { name: /^Fractions worksheet/ }).click()
    await heading('Fractions worksheet')
    await tab.getByText('Tanvi Rao has not handed this in yet.').waitFor()
    assert.equal(await button('Hand in').count(), 0)
    await snap('parent')
    await tab.locator('aside nav button').filter({ hasText: 'My classes' }).click()
    await tab.locator('.lms-card').filter({ hasText: 'Science' }).click()
    await heading('Shadows')
    assert.equal(await button('Mark as done').count(), 0)
    await tab.getByText('Not finished').waitFor()
  }
  // A teacher who is also a parent switches between the two views.
  const admin = (await call('demo', null, { school: 'maple' })).data.token
  const person = { action: 'staff', login: 'demoboth', name: 'Nila Das', active: true, password }
  const added = await call('crm', admin, {
    ...person,
    role: 'Education User',
    additional: ['Parent'],
  })
  assert.ok(added.status < 300, JSON.stringify(added.data))
  const both = await signIn('demoboth')
  await both.tab.getByText('No classes yet.', { exact: false }).waitFor()
  await both.view('Family')
  await both.tab.getByText('No student is linked to your sign-in yet.').waitFor()
  await both.view('Teaching')
  await both.tab.getByText('No classes yet.', { exact: false }).waitFor()
  for (const { tab } of [teacher, student, parent, both]) {
    await tab.unrouteAll({ behavior: 'ignoreErrors' })
    await tab.close()
  }
}
