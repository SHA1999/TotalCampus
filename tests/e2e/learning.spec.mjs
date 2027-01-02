import assert from 'node:assert/strict'
import { addLearningDemo, logins, pdfOf } from '../../tools/learning-demo.mjs'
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
  useCase('LMS-01', 'Write a library article as an administrator', async ({ openTab }) => {
    const { page, dialog, press, app, open, choose, alert, heading, confirm } = await openTab()
    await app('LMS')
    await open('Library')
    await page.getByText('The library is empty.', { exact: false }).waitFor()
    await press('Add to library')
    await dialog.getByLabel('Title').fill('Welcome to the library')
    await press('Add item')
    await alert('Choose a file to upload')
    await choose(dialog, 'Type', 'Article')
    await dialog.getByLabel('Text', { exact: true }).fill('Books and films for every class.')
    await press('Add item')
    await heading('Welcome to the library')
    await page.getByText('Books and films for every class.').waitFor()
    await press('Delete')
    await confirm.getByRole('button', { name: 'Delete item' }).click()
    await page.getByText('The library is empty.', { exact: false }).waitFor()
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
    await dialog.getByLabel('Recording link (optional)').fill('https://video.example.com/1')
    await press('Save lecture')
    await closed()
    await page.getByText('Lecture saved').waitFor()
    const recording = page.getByRole('link', { name: 'Watch the recording' })
    assert.equal(await recording.getAttribute('href'), 'https://video.example.com/1')
  })

  useCase('LMS-04', 'Organise units and lessons as a teacher', async ({ openTab }) => {
    const { page, dialog, press, button, closed, alert, view, openClass, heading } = await lms(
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
    // A file whose contents do not match its type is refused before upload.
    await dialog.getByLabel('Choose files').setInputFiles([
      { name: 'Echo.png', mimeType: 'image/png', buffer: await page.screenshot() },
      { name: 'Page.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<b>no</b>') },
    ])
    await dialog.getByText('must match the contents').waitFor()
    assert.ok(await button('Save lesson').isDisabled())
    await press('Remove Page.pdf')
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
    await dialog.getByRole('button', { name: /^Echo.png/ }).press('Enter')
    const picture = dialog.getByRole('img', { name: 'Echo.png' })
    assert.ok(await picture.evaluate((x) => x.decode().then(() => x.naturalWidth > 0)))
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
    await dialog.getByLabel('Time limit in minutes (optional)').fill('5')
    // Save the question for later quizzes, then add it again from the bank and take it out.
    await press('Save question 1 to the bank')
    await dialog.getByText('Saved to the question bank').waitFor()
    await press('Add from bank')
    await dialog.getByRole('checkbox', { name: /An echo is/ }).click()
    await press('Add 1 question')
    await dialog.getByRole('group', { name: 'Question 2' }).waitFor()
    await press('Remove question 2')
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
    // The first unfinished lesson opens, with its worksheet.
    await heading('Shadows')
    const popup = page.waitForEvent('popup')
    await page.getByRole('button', { name: /^Shadows worksheet.pdf/ }).click()
    await (await popup).close()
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
    await press('Next question')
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
    await page.getByLabel('Choose files').setInputFiles({
      name: 'Notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Torch at 10 cm.'),
    })
    await page.getByText('1 KB').waitFor()
    await press('Hand in')
    await press('Change answer')
    await page.getByRole('textbox', { name: /^Answer/ }).fill('A bigger shadow near the torch.')
    await press('Hand in')
    await page.getByText('A bigger shadow near the torch.').waitFor()
    await page.getByRole('button', { name: /^Notes.txt/ }).waitFor()
  })

  useCase('LMS-11', 'Follow a child’s classwork as a parent', async ({ openTab }) => {
    const { page, button, heading, open, follow } = await lms(openTab, logins.parent)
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

    // A course says why its questions are closed to a parent.
    await open('Courses')
    await page.locator('.course-card').filter({ hasText: 'Stay safe online' }).click()
    const note = page.getByRole('note').filter({ hasText: 'only Tanvi Rao can answer' })
    await note.waitFor()
    await follow('Look inside')
    await heading('Is this message safe?')
    await note.waitFor()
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

  useCase('LMS-13', 'Set the online class link as a teacher', async ({ openTab }) => {
    const { page, dialog, press, closed, alert, openClass, heading } = await lms(
      openTab,
      logins.teacher,
    )
    await openClass('Science')
    await heading('Science, Class 7 LMS')
    await press('Online class')
    await dialog.getByLabel('Meeting link (optional)').fill('meet')
    await press('Save settings')
    await alert('starts with https://')
    await dialog.getByLabel('Meeting link (optional)').fill('https://meet.example.com/science')
    await press('Save settings')
    await closed()
    await page.getByText('Settings saved').waitFor()
  })

  useCase(
    'LMS-14',
    'Answer a question in the class discussion as a teacher',
    async ({ openTab }) => {
      const { page, press, view, openClass, heading } = await lms(openTab, logins.teacher)
      await openClass('Science')
      await heading('Science, Class 7 LMS')
      await view('Discussion')
      const asked = page.getByRole('article', { name: 'Post by Rehan Gill' })
      await asked.getByText('Why is my shadow longer at 5 pm?').waitFor()
      await press('Reply to Rehan Gill')
      await page.getByLabel('Your reply').fill('The sun is lower then.')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      await page
        .getByRole('list', { name: '1 reply' })
        .getByText('The sun is lower then.')
        .waitFor()
    },
  )

  useCase('LMS-15', 'Keep a question bank as a teacher', async ({ openTab }) => {
    const { page, dialog, press, closed, view, openClass, heading } = await lms(
      openTab,
      logins.teacher,
    )
    await openClass('Science')
    await heading('Science, Class 7 LMS')
    await view('Question bank')
    await press('Edit An echo is')
    await dialog.getByLabel('Topic (optional)').fill('Sound')
    await press('Save question')
    await closed()
    await page.locator('tr').filter({ hasText: 'An echo is' }).getByText('Sound').waitFor()
  })

  useCase('LMS-16', 'Create a self-paced course and its final test', async ({ openTab }) => {
    const { page, dialog, press, heading, alert, view, follow, open } = await lms(
      openTab,
      logins.teacher,
    )
    await open('Courses')
    await heading('All courses')
    await page.getByText('Classes 6 to 12', { exact: false }).waitFor()
    await press('New course')
    await dialog.getByLabel('Course title').fill('Chess club')
    await press('Save course')
    await heading('Chess club')
    await press('New unit')
    await dialog.getByLabel('Unit title').fill('Openings')
    await press('Save unit')
    await dialog.waitFor({ state: 'hidden' })
    // A course needs a published lesson before students can see it.
    await press('Publish')
    await dialog.getByRole('radio', { name: /^Optional/ }).check()
    await press('Publish course')
    await alert('publish a lesson')
    await press('Cancel')
    await follow('← Courses')
    await page.locator('.course-card').filter({ hasText: 'Study skills' }).press('Enter')
    await view('Final test')
    await press('Edit test')
    await dialog.getByLabel('Pass mark (%)').fill('100')
    await press('Save test')
    await dialog.waitFor({ state: 'hidden' })
    await page.getByText('100% passes the test').waitFor()
  })

  useCase('LMS-17', 'Ask a question in the class discussion as a student', async ({ openTab }) => {
    const { page, press, button, confirm, view, openClass, heading } = await lms(
      openTab,
      logins.student,
    )
    await openClass('Science')
    await heading('Shadows')
    await view('Discussion')
    await page.getByRole('list', { name: '1 reply' }).getByText('The sun is lower then.').waitFor()
    await page.getByLabel('Ask a question').fill('Can I use a lamp?')
    await press('Post')
    const mine = page.getByRole('article', { name: 'Post by Tanvi Rao' })
    await mine.getByText('Can I use a lamp?').waitFor()
    // Students can remove only their own posts.
    assert.equal(await button('Remove the post by Rehan Gill').count(), 0)
    await press('Remove the post by Tanvi Rao')
    await confirm.getByRole('button', { name: 'Remove post' }).click()
    await mine.waitFor({ state: 'detached' })
  })

  useCase('LMS-18', 'Take a timed quiz as a student', async ({ openTab }) => {
    const { page, press, follow, heading, confirm, open } = await lms(openTab, logins.student)
    await open('Classwork')
    await press('To do')
    await follow('Fractions in ten minutes')
    // The questions stay hidden until the timer starts.
    assert.equal(await page.getByText('What is 1/2 + 1/4?').count(), 0)
    await press('Start')
    await confirm.getByRole('button', { name: 'Start quiz' }).click()
    await page.getByRole('radio', { name: '3/4' }).click()
    await page.getByText('1 of 2 answered, saved').waitFor()
    await page.reload()
    await page.getByRole('timer', { name: 'Time left' }).waitFor()
    await press('Previous question')
    assert.ok(await page.getByRole('radio', { name: '3/4' }).isChecked())
    // Move the page clock past ten minutes: the quiz hands itself in.
    await page.evaluate(() => {
      const real = performance.now.bind(performance)
      performance.now = () => real() + 601000
    })
    await page.getByText('The time ran out').waitFor()
    await heading('2 of 4 marks')
  })

  useCase(
    'LMS-19',
    'Finish a course and print the certificate as a student',
    async ({ openTab }) => {
      const { page, press, heading, open, follow } = await lms(openTab, logins.student)
      await open('Courses')
      const optional = page.getByRole('region', { name: 'Optional courses' })
      await optional.locator('.course-card').filter({ hasText: 'Study skills' }).press('Enter')
      await page.getByText('It opens when every lesson is finished.').waitFor()
      await follow('Start course')
      await heading('Plan your week')
      await press('Finish and continue')
      await heading('Take useful notes')
      await page.getByText('1 of 2 lessons finished').waitFor()
      await press('Finish and continue')
      const test = page.getByRole('region', { name: 'Final test' })
      await test.getByRole('radio', { name: 'Within a day' }).click()
      await press('Finish test')
      await test.getByRole('alert').filter({ hasText: 'Answer every question' }).waitFor()
      await press('Next question')
      await test.getByRole('radio', { name: 'Six hours without a stop' }).click()
      await press('Finish test')
      await test.getByText('Best result so far: 50%.').waitFor()
      await test.getByRole('radio', { name: 'Within a day' }).click()
      await press('Next question')
      await test.getByRole('radio', { name: 'Short sessions with breaks' }).click()
      await press('Finish test')
      await heading('Course completed')
      await page.evaluate(() => {
        window.print = () => undefined
      })
      await press('Print certificate')
      await page.emulateMedia({ media: 'print' })
      await page.getByRole('heading', { name: 'Certificate of completion' }).waitFor()
      await page.emulateMedia({ media: 'screen' })
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    },
  )

  useCase('LMS-20', 'Read class announcements as a parent', async ({ openTab }) => {
    const { page, view, heading } = await lms(openTab, logins.parent)
    await page.locator('aside nav button').filter({ hasText: 'My classes' }).click()
    await page.locator('.lms-card').filter({ hasText: 'Science' }).click()
    await heading('Shadows')
    await view('Announcements')
    await page.getByText('some thick card for the next lecture', { exact: false }).waitFor()
    // Parents see announcements but not the students' discussion or the class link.
    assert.equal(await page.getByText('Why is my shadow longer').count(), 0)
    assert.equal(await page.getByRole('link', { name: /^Join / }).count(), 0)
  })

  useCase('LMS-21', 'Create a quiz for a lesson with AI as a teacher', async ({ openTab }) => {
    const { phone, page, dialog, press, view, heading, openClass } = await lms(
      openTab,
      logins.teacher,
    )
    await openClass('Science')
    await heading('Science, Class 7 LMS')
    await view('Lessons')
    await press('Add a quiz to Echoes')
    const writer = dialog.getByRole('group', { name: 'Create with AI' })
    await writer.getByLabel('Topic (optional)').fill('Echoes in a hall')
    await writer.getByLabel('Questions').fill('25')
    await writer.getByRole('button', { name: 'Write 25 questions' }).click()
    await writer.getByRole('alert').filter({ hasText: 'from 1 to 20' }).waitFor()
    // Enter asks for the questions. It does not save the quiz.
    await writer.getByLabel('Questions').fill('5')
    await writer.getByLabel('Questions').press('Enter')
    await writer.getByRole('status').filter({ hasText: '5 questions added' }).waitFor()
    // The questions scroll on their own, so the settings and the save button stay in view.
    const box = (part) => part.boundingBox()
    assert.ok((await box(dialog)).width > 1000)
    await dialog
      .getByRole('textbox', { name: 'Question', exact: true })
      .last()
      .scrollIntoViewIfNeeded()
    assert.ok((await box(dialog.getByLabel('Due date').first())).y > (await box(dialog)).y)
    // On a phone the same dialog takes the whole screen.
    await phone('New quiz', async () => assert.equal((await box(dialog)).width, 390))
    // Every question can be edited or removed before students see it.
    await press('Remove question 5')
    const first = dialog.getByRole('group', { name: 'Question 1' })
    await first
      .getByRole('textbox', { name: 'Question', exact: true })
      .fill('An echo is sound that')
    await first.getByLabel('Option 1', { exact: true }).fill('Bounces back')
    await press('Save quiz')
    await heading('Echoes quiz')
    await page.getByText('For the lesson “Echoes”').waitFor()
  })

  useCase('LMS-22', 'Finish a lesson by taking its quiz as a student', async ({ openTab }) => {
    const { page, button, press, view, follow, heading, confirm, openClass } = await lms(
      openTab,
      logins.student,
    )
    await openClass('Science')
    await view('Lessons')
    await page.getByRole('navigation', { name: 'Lessons' }).getByText('Echoes').click()
    await heading('Echoes')
    // Handing in the quiz finishes the lesson, so there is no other way to mark it done.
    assert.equal(await button('Mark as done').count(), 0)
    await follow('Take the quiz')
    await page.getByRole('radio', { name: 'Bounces back' }).click()
    for (const n of [2, 3, 4]) {
      await press('Next question')
      await page.getByText(`Question ${n} of 4`).waitFor()
      await page.getByRole('radio').nth(1).click()
    }
    await press('Hand in')
    await confirm.getByRole('button', { name: 'Hand in' }).click()
    await page.getByRole('heading', { name: /^\d of 4 marks$/ }).waitFor()
    // This teacher chose to show the answers at once.
    await page
      .getByText(/Correct answer/)
      .first()
      .waitFor()
    await follow('Back to the lesson')
    await heading('Echoes')
    await page.getByText('2 of 4 lessons finished').waitFor()
    assert.equal(await button('Mark as not done').count(), 0)
  })

  useCase('LMS-23', 'See how the class did in a quiz as a teacher', async ({ openTab }) => {
    const { page, dialog, press, view, heading, openClass } = await lms(openTab, logins.teacher)
    await page.getByRole('region', { name: 'Quiz results' }).getByText('Mirrors check').waitFor()
    await openClass('Science')
    await view('Lessons')
    await page.getByRole('link', { name: 'Quiz for Mirrors and reflection: 1 of 3 taken' }).click()
    await heading('1 of 3 took the quiz')
    await page.getByText('Not yet: Tanvi Rao, Esha Pillai.').waitFor()
    await page.getByText('1 student chose “60°”. The answer is “30°”.').waitFor()
    await press('Suggest what to reteach')
    await page.getByRole('button', { name: 'Suggest again' }).waitFor()
    // A practice quiz starts from the questions the class missed.
    await press('Make a practice quiz')
    assert.match(
      await dialog.getByLabel('Topic', { exact: true }).inputValue(),
      /flat mirror at 30°/,
    )
    await press('Cancel')
  })

  useCase('LMS-24', 'Add a book and a film to the library as a teacher', async ({ openTab }) => {
    const { page, dialog, press, open, choose, closed, alert, heading, follow } = await lms(
      openTab,
      logins.teacher,
    )
    await open('Library')
    await press('Add to library')
    await dialog.getByLabel('File', { exact: true }).setInputFiles({
      name: 'Sound_basics.pdf',
      mimeType: 'application/pdf',
      buffer: pdfOf([
        ['Sound basics', 'Sound is a wave.'],
        ['Echoes', 'Sound comes back.'],
      ]),
    })
    // The first page becomes the cover, and the name of the file becomes the title.
    await dialog.getByRole('img', { name: 'Cover of the chosen file' }).waitFor()
    assert.equal(await dialog.getByLabel('Title').inputValue(), 'Sound basics')
    await choose(dialog, 'Subject', 'Science')
    await choose(dialog, 'From class', 'Class 6')
    await choose(dialog, 'To class', 'Class 8')
    await press('Add item')
    await heading('Sound basics')
    await page.getByText('Book, PDF · Science · Classes 6 to 8').waitFor()
    await follow('← Library')
    const card = page.locator('.lms-shelf-card').filter({ hasText: 'Sound basics' })
    assert.ok(
      await card.locator('img').evaluate((x) => x.decode().then(() => x.naturalWidth > 100)),
    )
    await press('Add to library')
    await choose(dialog, 'Type', 'Video')
    await press('Use a link')
    await dialog.getByLabel('Link').fill('example.com/film')
    await dialog.getByLabel('Title').fill('How echoes work')
    await press('Add item')
    await alert('starts with https://')
    await dialog.getByLabel('Link').fill('https://example.com/film')
    await dialog.getByRole('checkbox', { name: 'Show this to students' }).click()
    await press('Add item')
    await heading('How echoes work')
    await page.getByText('Draft, hidden from students', { exact: false }).waitFor()
    await press('Edit')
    await dialog.getByRole('checkbox', { name: 'Show this to students' }).click()
    await press('Save item')
    await closed()
    await page.getByText('Item saved').waitFor()
  })

  useCase('LMS-25', 'Read a library book as a student', async ({ openTab }) => {
    const { page, press, open, choose, heading, follow, fits, button } = await lms(
      openTab,
      logins.student,
    )
    await open('Library')
    const cards = page.locator('.lms-shelf-card')
    await cards.filter({ hasText: 'The Shadow Team' }).click()
    await heading('The Shadow Team')
    assert.equal(await button('Edit').count(), 0)
    const reader = page.getByRole('region', { name: 'Read The Shadow Team' })
    await reader.getByRole('heading', { name: 'The dark hall' }).waitFor()
    await press('Contents')
    await reader.getByRole('button', { name: 'The longest shadow' }).click()
    await reader.getByText('Every shadow reached the far goal.', { exact: false }).waitFor()
    await press('Larger text')
    await press('Warm page')
    await press('Save for later')
    await button('Saved').waitFor()
    // A slow connection saves her place only after the library has loaded.
    await page.route('**/api/library/*/place', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      await route.continue()
    })
    await follow('← Library')
    // The book waits where she stopped.
    const started = page.getByRole('region', { name: 'Continue' })
    await started.getByRole('link', { name: /The Shadow Team/ }).click()
    await reader.getByRole('heading', { name: 'The longest shadow' }).waitFor()
    await follow('← Library')

    await page.getByLabel('Search the library').fill('sound')
    await cards.filter({ hasText: 'The Shadow Team' }).waitFor({ state: 'detached' })
    await cards.filter({ hasText: 'Sound basics' }).click()
    const pdf = page.getByRole('region', { name: 'Read Sound basics' })
    await pdf.getByText('of 2').waitFor()
    await pdf.getByText('Sound is a wave.').waitFor({ state: 'attached' })
    await pdf.getByRole('document').focus()
    await page.keyboard.press('ArrowRight')
    await pdf.getByText('Sound comes back.').waitFor({ state: 'attached' })
    assert.equal(await pdf.getByLabel('Page', { exact: true }).inputValue(), '2')
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('PDF reader')
    await follow('← Library')
    // The search is still there. Clearing it shows every shelf again.
    await press('Clear search')
    await choose(page, 'Sort by', 'Title, A to Z')
    await press('Saved')
    await cards.filter({ hasText: 'Sound basics' }).waitFor({ state: 'detached' })
    assert.equal(await cards.count(), 1)
    await fits('Library')
  })

  useCase('LMS-26', 'Open the library for a child as a parent', async ({ openTab }) => {
    const { page, press, open, heading, button } = await lms(openTab, logins.parent)
    await open('Library')
    await page.getByText('Tanvi Rao · Class 7 LMS').waitFor()
    assert.equal(await button('Add to library').count(), 0)
    // The place where Tanvi stopped is hers alone.
    assert.equal(await page.getByRole('region', { name: 'Continue' }).count(), 0)
    await press('Articles')
    await page.getByRole('link', { name: /How to read a science chapter/ }).click()
    await heading('How to read a science chapter')
    await page.getByText('Draw what you read.').waitFor()
  })

  useCase(
    'LMS-27',
    'Write a course with a video, slides and questions as a teacher',
    async ({ openTab }) => {
      const { page, dialog, press, heading, alert, open, closed, follow } = await lms(
        openTab,
        logins.teacher,
      )
      await open('Courses')
      await press('New course')
      await dialog.getByLabel('Course title').fill('Fire drill')
      await dialog.getByLabel('Category (optional)').fill('Safety')
      await dialog.getByLabel('Point 1', { exact: true }).fill('Leave the building in two minutes')
      await press('Save course')
      await heading('Fire drill')
      await press('New unit')
      await dialog.getByLabel('Unit title').fill('Leaving')
      await press('Save unit')
      await closed()

      // A video that stops for a question.
      await press('Add video to Leaving')
      await dialog.getByLabel('Lesson title').fill('Hear the bell')
      await press('Save lesson')
      await alert('Choose a video')
      await dialog
        .getByLabel('MP4 or WebM', { exact: true })
        .setInputFiles('tools/samples/unsafe-message.webm')
      // Captions are saved with the video at once.
      const captions = dialog.getByLabel('Captions file')
      await dialog.getByRole('button', { name: 'Add captions' }).waitFor()
      await captions.setInputFiles({
        name: 'Bell.srt',
        mimeType: 'application/x-subrip',
        buffer: Buffer.from('The bell rings.'),
      })
      await alert('This is not a captions file')
      await captions.setInputFiles({
        name: 'Bell.srt',
        mimeType: 'application/x-subrip',
        buffer: Buffer.from('1\n00:00:00,000 --> 00:00:05,000\nThe bell rings.\n'),
      })
      await dialog.getByText('Bell.srt', { exact: true }).waitFor()
      await dialog.getByRole('button', { name: 'Replace captions' }).waitFor()
      await press('Add question')
      const question = dialog.getByRole('group', { name: 'Question 1' })
      await question.getByLabel('Stop at').fill('0:0x')
      await question.getByLabel('Question', { exact: true }).fill('What do you do first?')
      await question.getByLabel('Option 1', { exact: true }).fill('Pack your bag')
      await question.getByLabel('Option 2', { exact: true }).fill('Walk out')
      await question.getByRole('radio', { name: 'Option 2 is correct' }).check()
      await press('Save lesson')
      await alert('enter a time such as 1:30')
      await question.getByLabel('Stop at').fill('0:03')
      await press('Preview as a student')
      const watched = page.getByRole('dialog', { name: 'Hear the bell' })
      const words = await watched.locator('video').evaluate(async (video) => {
        const [track] = video.textTracks
        track.mode = 'showing'
        for (let i = 0; i < 50 && !track.cues?.length; i++)
          await new Promise((r) => setTimeout(r, 100))
        return track.cues[0].text
      })
      assert.equal(words, 'The bell rings.')
      await watched.getByRole('button', { name: 'Close' }).first().click()
      await press('Save lesson')
      await closed()
      await page.getByText('Video · 1 min · 1 question').waitFor()

      // Slides made in the app, played before they are saved.
      await press('Add slides to Leaving')
      await dialog.getByLabel('Lesson title').fill('The way out')
      await dialog.getByLabel('Slide title').fill('Walk, do not run')
      await dialog.getByRole('button', { name: 'Slide', exact: true }).click()
      await press('Preview as a student')
      await alert('Slide 2 is empty')
      await dialog.getByLabel('Slide text').fill('- Stay in line\n- Meet at the gate')
      await press('Preview as a student')
      const preview = page.getByRole('dialog', { name: 'The way out' })
      await preview.getByRole('heading', { name: 'Walk, do not run' }).waitFor()
      await preview.getByRole('button', { name: 'Next', exact: true }).click()
      await preview.getByText('Meet at the gate').waitFor()
      await preview.getByRole('button', { name: 'Finish', exact: true }).click()
      await preview.getByText('The lesson counts as finished here.').waitFor()
      await preview.getByRole('button', { name: 'Close' }).first().click()
      await press('Save lesson')
      await closed()

      // Slides from a PDF.
      await press('Add slides to Leaving')
      await dialog.getByLabel('Lesson title').fill('Meeting point')
      await dialog.locator('.tabs').getByText('Upload a PDF', { exact: true }).click()
      await dialog.getByLabel('PDF', { exact: true }).setInputFiles({
        name: 'Gate.pdf',
        mimeType: 'application/pdf',
        buffer: pdfOf([['The gate'], ['Stay with your class']]),
      })
      await dialog.getByRole('button', { name: 'Replace' }).waitFor()
      await press('Save lesson')
      await closed()

      // Everyone in the section must finish it by the last day.
      await press('Publish')
      await dialog.getByRole('radio', { name: /^Mandatory/ }).check()
      await dialog.getByRole('radio', { name: 'Only some sections' }).check()
      await press('Publish course')
      await alert('Choose at least one section')
      await dialog.getByRole('checkbox', { name: /7 LMS, \d{4}–\d{2}$/ }).click()
      await dialog.getByText('3 students will get this course.').waitFor()
      await press('Publish course')
      await closed()
      await page.getByText('Course published').waitFor()
      await page.getByText('7 LMS', { exact: false }).first().waitFor()
      await follow('← Courses')
      await page.locator('main .tabs').getByText('Mandatory', { exact: true }).click()
      const card = page.locator('.course-card').filter({ hasText: 'Fire drill' })
      await card.getByText('0 of 3 students completed').waitFor()
    },
  )

  useCase(
    'LMS-28',
    'Finish a mandatory course with a video and slides as a student',
    async ({ openTab }) => {
      const { page, press, heading, open, follow, fits } = await lms(openTab, logins.student)
      const required = page.getByRole('region', { name: 'Mandatory courses' })
      await required.getByRole('link', { name: /^Stay safe online/ }).click()
      await page.getByText('Each lesson opens after the one before it.').waitFor()
      await follow('Start course')
      await heading('Is this message safe?')
      const video = page.locator('video')
      await video.evaluate((x) => {
        x.muted = true
        x.playbackRate = 4
        // A mandatory video cannot be skipped.
        x.currentTime = 19
      })
      await page.waitForFunction(() => document.querySelector('video').currentTime < 5)
      assert.ok(await page.getByRole('button', { name: 'Finish and continue' }).isDisabled())
      await video.evaluate((x) => x.play())
      await page.getByRole('radio', { name: 'Reply quickly' }).check()
      await press('Check answer')
      await page.getByText('Try another answer.').waitFor()
      await page.getByRole('radio', { name: 'Leave it and tell an adult' }).check()
      await press('Check answer')
      await page.getByText('A real prize never needs your password.').waitFor()
      await press('Keep watching')
      await page.getByText('Lesson finished', { exact: true }).waitFor()
      await press('Next lesson')

      await heading('A strong password in three steps')
      await press('Next')
      await page.keyboard.press('ArrowRight')
      await page.getByRole('radio', { name: 'river-lamp-biscuit-42' }).check()
      assert.ok(await page.getByRole('button', { name: 'Next', exact: true }).isDisabled())
      await press('Check answer')
      await press('Next')
      await heading('One account, one password')
      await fits()
      await page
        .getByRole('group', { name: 'Strong passwords slides' })
        .getByRole('button', { name: 'Next lesson' })
        .click()

      await heading('Who to tell')
      await page.getByText('1 question left to answer').waitFor()
      await page.getByRole('radio', { name: 'Tell an adult you trust' }).check()
      await press('Check answer')
      await press('Finish and continue')
      await heading('Course completed')
      await open('Overview', 'LMS')
      await required.getByText('Fire drill').waitFor()
      assert.equal(await required.getByText('Stay safe online').count(), 0)
    },
  )

  useCase('LMS-29', 'See who is behind in a mandatory course', async ({ openTab }) => {
    const { page, open, view } = await lms(openTab, logins.teacher)
    await open('Courses')
    await page.locator('.course-card').filter({ hasText: 'Stay safe online' }).press('Enter')
    await view('Students')
    const list = page.getByRole('region', { name: 'Students' })
    const row = (name) => list.locator('tr').filter({ hasText: name })
    await row('Tanvi Rao').getByText('Completed').waitFor()
    await row('Rehan Gill').getByText('Not started').waitFor()
    await list.locator('.tabs').getByText('Not started', { exact: true }).click()
    await row('Tanvi Rao').waitFor({ state: 'detached' })
    await list.getByLabel('Search students').fill('esha')
    await row('Rehan Gill').waitFor({ state: 'detached' })
    await row('Esha Pillai').waitFor()
  })
}
