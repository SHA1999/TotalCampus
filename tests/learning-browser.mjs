import assert from 'node:assert/strict'
import { addLearningDemo, caller, logins, password } from '../tools/learning-demo.mjs'

// Adds the sample class, then uses it as a teacher, a student and a parent.
export async function learningJourney({ api, openTab }) {
  const call = caller(api)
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
    await dialog.getByLabel('Recording link (optional)').fill('https://video.example.com/1')
    await snap('lecture-dialog')
    await press('Save lecture')
    await closed()
    await tab.getByText('Lecture saved').waitFor()
    await follow('Watch the recording')
    const pages = tab.context().pages()
    if (pages.at(-1) !== tab) await pages.at(-1).close()

    // The Join button appears 15 minutes before the first lecture of next week.
    const first = tab.locator('.lms-day li').first()
    const starts = (await first.locator('time').innerText()).slice(0, 5)
    const label = await first.getByRole('button').getAttribute('aria-label')
    const start = Date.parse(`${label.slice(-10)}T${starts}:00+05:30`)
    const setClock = (time) =>
      tab.evaluate((x) => sessionStorage.setItem('test-clock', String(x - Date.now())), time)
    await tab.addInitScript(() => {
      const shift = Number(sessionStorage.getItem('test-clock') ?? 0)
      const RealDate = Date
      if (shift)
        window.Date = class extends RealDate {
          constructor(...parts) {
            super(...(parts.length ? parts : [RealDate.now() + shift]))
          }
        }
    })
    for (const [minutes, shown] of [
      [20, 0],
      [10, 1],
    ]) {
      await setClock(start - minutes * 60000)
      await tab.reload()
      await press('Next week')
      await tab.getByText('Watch the recording').waitFor()
      const join = first.getByRole('link', { name: /^Join Science/ })
      assert.equal(await join.count(), shown)
      if (shown) {
        assert.match(await join.getAttribute('href'), /^https:\/\/meet\.example\.com/)
        await snap('join')
        await phone('join')
      }
    }
    await tab.evaluate(() => sessionStorage.removeItem('test-clock'))
    await tab.reload()

    await press('Online class')
    await dialog.getByLabel('Meeting link (optional)').fill('meet')
    await press('Save settings')
    await dialog.getByRole('alert').filter({ hasText: 'starts with https://' }).waitFor()
    await dialog.getByLabel('Meeting link (optional)').fill('https://meet.example.com/science')
    await snap('online-dialog')
    await press('Save settings')
    await closed()
    await tab.getByText('Settings saved').waitFor()

    await view('Discussion')
    const asked = tab.getByRole('article', { name: 'Post by Rehan Gill' })
    await asked.getByText('Why is my shadow longer at 5 pm?').waitFor()
    await press('Reply to Rehan Gill')
    await tab.getByLabel('Your reply').fill('The sun is lower then.')
    await tab.keyboard.press('Tab')
    await tab.keyboard.press('Enter')
    await tab.getByRole('list', { name: '1 reply' }).getByText('The sun is lower then.').waitFor()
    await snap('discussion')
    await phone('discussion')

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
    await dialog.getByRole('alert').filter({ hasText: 'Add some text, a link or a file' }).waitFor()
    await dialog.getByLabel('Video or page link (optional)').fill('example.com')
    await press('Save lesson')
    await dialog.getByRole('alert').filter({ hasText: 'starts with https://' }).waitFor()
    await dialog.getByLabel('Video or page link (optional)').fill('https://example.com/echo')
    const choose = dialog.getByLabel('Choose files')
    const picture = { name: 'Echo.png', mimeType: 'image/png', buffer: await tab.screenshot() }
    await choose.setInputFiles([
      picture,
      { name: 'Page.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<b>no</b>') },
    ])
    await dialog.getByText('must match the contents').waitFor()
    assert.ok(await button('Save lesson').isDisabled())
    await snap('lesson-dialog')
    await press('Remove Page.pdf')
    await press('Save lesson')
    await closed()
    await press('Move Sound up')
    await tab.getByText('Order saved').waitFor()
    await press('Delete Sound')
    await tab.getByRole('alertdialog').getByRole('button', { name: 'Delete unit' }).click()
    await tab.getByRole('alert').filter({ hasText: 'Delete the lessons' }).waitFor()
    await press('Read Echoes')
    await dialog.getByRole('link', { name: 'example.com/echo' }).waitFor()
    await dialog.getByRole('button', { name: /^Echo.png/ }).press('Enter')
    await dialog.getByRole('img', { name: 'Echo.png' }).waitFor()
    assert.ok(
      await dialog
        .getByRole('img', { name: 'Echo.png' })
        .evaluate((x) => x.decode().then(() => x.naturalWidth > 0)),
    )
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
    await dialog.getByLabel('Time limit in minutes (optional)').fill('5')
    await press('Save question 1 to the bank')
    await dialog.getByText('Saved to the question bank').waitFor()
    await press('Add from bank')
    await dialog.getByRole('checkbox', { name: /An echo is/ }).click()
    await snap('quiz-dialog')
    await press('Add 1 question')
    await dialog.getByRole('group', { name: 'Question 2' }).waitFor()
    await press('Remove question 2')
    await tab.setViewportSize({ width: 390, height: 844 })
    await tab.screenshot({ path: '.local/learning-quiz-dialog-mobile.png' })
    await tab.setViewportSize({ width: 1440, height: 1000 })
    await press('Save classwork')
    await heading('Sound quiz')

    await follow('Class 7 LMS, Science')
    await view('Question bank')
    await press('Edit An echo is')
    await dialog.getByLabel('Topic (optional)').fill('Sound')
    await snap('question-dialog')
    await press('Save question')
    await closed()
    await tab.locator('tr').filter({ hasText: 'An echo is' }).getByText('Sound').waitFor()
    await snap('bank')
    await phone('bank')

    const section = (name) => tab.locator('aside nav button').filter({ hasText: name }).click()
    await section('Courses')
    await heading('All courses')
    await tab.getByText('Classes 6 to 12').waitFor()
    await snap('courses')
    await press('New course')
    await dialog.getByLabel('Course title').fill('Chess club')
    await press('Save course')
    await heading('Chess club')
    await press('New unit')
    await dialog.getByLabel('Unit title').fill('Openings')
    await press('Save unit')
    await closed()
    await press('Edit course')
    await dialog.getByRole('checkbox', { name: 'Show this course to students' }).click()
    await press('Save course')
    await dialog.getByRole('alert').filter({ hasText: 'publish a lesson' }).waitFor()
    await press('Cancel')
    await follow('← Courses')
    await tab.locator('.lms-card').filter({ hasText: 'Study skills' }).press('Enter')
    await view('Final test')
    await press('Edit test')
    await dialog.getByLabel('Pass mark (%)').fill('100')
    await snap('test-dialog')
    await press('Save test')
    await closed()
    await tab.getByText('100% passes the test').waitFor()
    await phone('course')
    await section('Classwork')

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
    const { tab, button, view, press, follow, heading, snap, phone } = student
    await heading('Subjects')
    // During the third period the lecture that is on comes first. A weekly holiday has none.
    const school = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
    await tab.clock.setFixedTime(new Date(school + 'T10:45:00+05:30'))
    await tab.reload()
    await heading('Subjects')
    const now = tab.getByRole('region', { name: 'Lecture now' })
    if (await tab.locator('.lms-day li').count()) {
      await now.getByText('30 min left').waitFor()
      const online = tab.locator('.lms-day li[data-state=Now]').filter({ hasText: 'Online' })
      const join = await now.getByRole('link', { name: /^Join / }).count()
      assert.equal(join, await online.count())
      if (join)
        assert.match(
          await now.getByRole('link', { name: /^Join / }).getAttribute('href'),
          /^https:\/\/meet\.example\.com/,
        )
      assert.equal(await tab.locator('.lms-day li[data-state=Now]').count(), 1)
      await tab.locator('.lms-day').getByText('Next', { exact: true }).waitFor()
    } else await now.getByText('No lectures today').waitFor()
    await tab.getByText('Tanvi Rao · Class 7 LMS').waitFor()
    await tab.getByRole('region', { name: 'Work to do' }).getByText('Light check').waitFor()
    await tab.getByRole('region', { name: 'Announcements' }).getByText('thick card').waitFor()
    await snap('student')
    await phone('student')
    await press('Dark theme')
    await snap('student-dark')
    await press('Light theme')

    await tab.locator('.lms-card').filter({ hasText: 'Science' }).press('Enter')
    // The first unfinished lesson opens.
    await heading('Shadows')
    const popup = tab.waitForEvent('popup')
    await tab.getByRole('button', { name: /^Shadows worksheet.pdf/ }).click()
    const sheet = await popup
    await sheet.close()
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

    await view('Discussion')
    await tab.getByRole('list', { name: '1 reply' }).getByText('The sun is lower then.').waitFor()
    await tab.getByLabel('Ask a question').fill('Can I use a lamp?')
    await press('Post')
    const mine = tab.getByRole('article', { name: 'Post by Tanvi Rao' })
    await mine.getByText('Can I use a lamp?').waitFor()
    assert.equal(await button('Remove the post by Rehan Gill').count(), 0)
    await snap('student-discussion')
    await phone('student-discussion')
    await press('Remove the post by Tanvi Rao')
    await tab.getByRole('alertdialog').getByRole('button', { name: 'Remove post' }).click()
    await mine.waitFor({ state: 'detached' })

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
    await tab.getByRole('alert').filter({ hasText: 'Write an answer, or add a file' }).waitFor()
    await tab.getByRole('textbox', { name: /^Answer/ }).fill('My first try')
    await tab.getByLabel('Choose files').setInputFiles({
      name: 'Notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Torch at 10 cm.'),
    })
    await tab.getByText('1 KB').waitFor()
    await press('Hand in')
    await press('Change answer')
    await tab.getByRole('textbox', { name: /^Answer/ }).fill('A bigger shadow near the torch.')
    await press('Hand in')
    await tab.getByText('A bigger shadow near the torch.').waitFor()
    await tab.getByRole('button', { name: /^Notes.txt/ }).waitFor()
    await snap('assignment')
    await phone('assignment')
    await follow('← Classwork')
    await press('Done')
    await tab.getByText('Light check').waitFor()
    await snap('student-classwork')
    await phone('student-classwork')

    // A timed quiz keeps its answers through a reload and hands itself in.
    await press('To do')
    await follow('Fractions in ten minutes')
    assert.equal(await tab.getByText('What is 1/2 + 1/4?').count(), 0)
    await snap('timed-start')
    await press('Start')
    await tab.getByRole('alertdialog').getByRole('button', { name: 'Start quiz' }).click()
    await tab.getByRole('radio', { name: '3/4' }).click()
    await tab.getByText('1 of 2 answered, saved').waitFor()
    await tab.reload()
    await tab.getByRole('timer', { name: 'Time left' }).waitFor()
    assert.ok(await tab.getByRole('radio', { name: '3/4' }).isChecked())
    await snap('timed-quiz')
    await phone('timed-quiz')
    await tab.evaluate(() => {
      const real = performance.now.bind(performance)
      performance.now = () => real() + 601000
    })
    await tab.getByText('The time ran out').waitFor()
    await heading('2 of 4 marks')

    await tab.locator('aside nav button').filter({ hasText: 'Courses' }).click()
    await tab.locator('.lms-card').filter({ hasText: 'Study skills' }).press('Enter')
    await heading('Plan your week')
    await tab.getByText('It opens when every lesson is finished.').waitFor()
    await snap('student-course')
    await press('Mark as done')
    await tab.getByText('1 of 2 lessons finished').waitFor()
    await press('Next')
    await heading('Take useful notes')
    await press('Mark as done')
    const test = tab.getByRole('region', { name: 'Final test' })
    await test.getByRole('radio', { name: 'Within a day' }).click()
    await press('Finish test')
    await test.getByRole('alert').filter({ hasText: 'Answer every question' }).waitFor()
    await test.getByRole('radio', { name: 'Six hours without a stop' }).click()
    await press('Finish test')
    await test.getByText('Best result so far: 50%.').waitFor()
    await test.getByRole('radio', { name: 'Within a day' }).click()
    await test.getByRole('radio', { name: 'Short sessions with breaks' }).click()
    await snap('final-test')
    await phone('final-test')
    await press('Finish test')
    await heading('Course completed')
    await snap('completed')
    await tab.evaluate(() => {
      window.print = () => undefined
    })
    await press('Print certificate')
    await tab.emulateMedia({ media: 'print' })
    await tab.getByRole('heading', { name: 'Certificate of completion' }).waitFor()
    await tab.screenshot({ path: '.local/learning-certificate.png' })
    await tab.emulateMedia({ media: 'screen' })
    await tab.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  }

  const parent = await signIn(logins.parent)
  {
    const { tab, button, view, heading, snap } = parent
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
    await view('Announcements')
    await tab.getByText('some thick card for the next lecture', { exact: false }).waitFor()
    assert.equal(await tab.getByText('Why is my shadow longer').count(), 0)
    assert.equal(await tab.getByRole('link', { name: /^Join / }).count(), 0)
    await snap('parent-announcements')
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
