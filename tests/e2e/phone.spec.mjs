import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { logins } from '../../tools/learning-demo.mjs'
import { origin, password } from './harness.mjs'

async function findSchool({ page, press }, code) {
  await page.getByLabel('School code').fill(code)
  await press('Continue')
}
async function signIn({ page, press }, login) {
  await page.getByLabel('Username').fill(login)
  await page.getByLabel('Password').fill(password)
  await press('Sign in')
}

// Opens the phone app at phone size and signs in as someone from the learning demo family.
async function phone(openTab, login, view = '') {
  const tab = await openTab({ width: 390, height: 844 })
  const { page, press } = tab
  await page.goto(origin + '/m')
  await findSchool(tab, 'maple')
  await signIn(tab, login)
  await page.getByRole('navigation', { name: 'Main' }).waitFor()
  if (view) await page.goto(origin + '/m?view=' + view)
  const menu = (name) =>
    page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name }).click()
  const title = (name) => page.getByRole('heading', { name, level: 1, exact: true }).waitFor()
  const tap = (name) => page.getByRole('button', { name }).first().click()
  const sheet = page.getByRole('dialog')
  return { ...tab, menu, title, tap, sheet }
}

export default function phoneUseCases(useCase) {
  useCase('PHN-01', 'Use the phone app as a student', async ({ openTab }) => {
    const { page, menu, title, tap, sheet, fits } = await phone(openTab, logins.student)
    await title('Hello Tanvi')
    await fits('Home')
    await menu('Timetable')
    await title('Timetable')
    await page.getByRole('button', { name: 'Next week' }).click()
    await page.getByRole('region', { name: 'Classes' }).waitFor()
    await fits('Timetable')
    await menu('Lessons')
    await tap(/^M Mathematics|^Mathematics/)
    await page.getByRole('heading', { name: 'Equivalent fractions' }).waitFor()
    await page.getByRole('button', { name: 'Mark as done', exact: true }).click()
    await page.getByRole('heading', { name: 'Adding fractions' }).waitFor()
    // The phone's own back button returns to the list.
    await page.goBack()
    await title('Lessons')
    await page.getByRole('img', { name: '1 of 2 lessons done' }).waitFor()
    await menu('Classwork')
    await tap(/Fractions worksheet/)
    await title('Fractions worksheet')
    const answer = page.getByRole('textbox', { name: /^Answer/ })
    await answer.fill('1. 3/4 + 1/8 = 7/8')
    // What is written stays when the student looks at something else first.
    await menu('Timetable')
    await page.goBack()
    assert.equal(await answer.inputValue(), '1. 3/4 + 1/8 = 7/8')
    await page.getByRole('button', { name: 'Hand in', exact: true }).click()
    await sheet.getByText('Handed in', { exact: true }).waitFor()
    await sheet.getByRole('button', { name: 'Back to classwork' }).click()
    await title('Classwork')
    await page.getByRole('button', { name: /^Done/ }).click()
    await page.getByRole('button', { name: /Fractions worksheet/ }).waitFor()
    await fits('Classwork')
  })

  useCase('PHN-02', 'Take a timed quiz on the phone', async ({ openTab, call }) => {
    const { token } = (
      await call('login', null, { school: 'maple', login: logins.teacher, password })
    ).data
    const science = (await call('learning/teaching', token)).data
    const { sectionId, subjectId } = science.classes.find((x) => x.subject === 'Science')
    const question = (prompt) => ({ prompt, options: ['Yes', 'No'], answer: 0, marks: 1 })
    const made = await call('learning/work', token, {
      id: randomUUID(),
      sectionId,
      subjectId,
      kind: 'Quiz',
      title: 'Phone quiz',
      instructions: '',
      due: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(
        Date.now() + 3 * 86400000,
      ),
      maximum: 2,
      minutes: 5,
      questions: [question('Is light fast?'), question('Can you see around a corner?')],
      published: true,
      version: 0,
    })
    assert.ok(made.status < 400, JSON.stringify(made.data))
    const { page, title, tap, sheet, press } = await phone(openTab, logins.student, 'work')
    await tap(/Phone quiz/)
    await title('Phone quiz')
    await press('Start quiz')
    await page.getByRole('timer').waitFor()
    await page.locator('label', { hasText: 'Yes' }).click()
    await page.getByText('Answers saved').waitFor()
    // The time and the saved answer survive a reload.
    await page.reload()
    await page.getByRole('timer').waitFor()
    await page.getByText('Question 2 of 2, 1 mark').waitFor()
    await press('Finish')
    await sheet.getByText('1 question left blank.').waitFor()
    await sheet.getByRole('button', { name: 'Hand in' }).click()
    await sheet.getByRole('heading', { name: 'Handed in' }).waitFor()
    await sheet.getByRole('button', { name: 'Back to classwork' }).click()
    await title('Classwork')
  })

  useCase('PHN-03', 'Pay fees on the phone as a parent', async ({ openTab }) => {
    const { page, menu, title, sheet, fits } = await phone(openTab, logins.parent)
    await title('Hello Suresh')
    await fits('Home')
    await menu('Fees')
    await title('Fees')
    await fits('Fees')
    await page.getByRole('checkbox').first().uncheck()
    assert.ok(await page.getByRole('button', { name: /^Pay ₹/ }).isDisabled())
    await page.getByRole('checkbox').first().check()
    await page.getByRole('button', { name: /^Pay ₹/ }).click()
    await sheet.getByText('no money moves').waitFor()
    await sheet.getByRole('button', { name: 'Make it fail' }).click()
    await sheet.getByRole('alert').filter({ hasText: 'Nothing was charged' }).waitFor()
    await sheet.getByRole('button', { name: 'Pay (test)' }).click()
    await sheet.getByRole('heading', { name: /₹.* paid/ }).waitFor()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await sheet.waitFor({ state: 'hidden' })
    await page.getByText(/^Paid online on/).waitFor()
    // A student sees the bill but cannot pay it.
    const student = await phone(openTab, logins.student, 'fees')
    await student.page.getByText(/^Paid online on/).waitFor()
    assert.equal(await student.page.getByRole('button', { name: /^Pay / }).count(), 0)
  })

  useCase('PHN-04', 'Ask for leave on the phone as a parent', async ({ openTab }) => {
    const { page, menu, sheet, press } = await phone(openTab, logins.parent)
    await menu('Attendance')
    await press('Ask for leave')
    // The sheet closes when it is pulled down.
    await sheet.getByRole('button', { name: 'Send request' }).waitFor()
    await page.waitForTimeout(500)
    const grip = await page.locator('.m-grip').boundingBox()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 10)
    await page.mouse.down()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 200, { steps: 6 })
    await page.mouse.up()
    await sheet.waitFor({ state: 'hidden' })
    await press('Ask for leave')
    await sheet.getByRole('button', { name: 'Not well' }).click()
    await sheet.getByRole('button', { name: 'Send request' }).click()
    await sheet.getByRole('heading', { name: 'Leave asked for' }).waitFor()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await page.getByText('Pending', { exact: true }).waitFor()
    await page.getByRole('button', { name: /^Cancel leave from/ }).click()
    await page.getByText('Cancelled', { exact: true }).waitFor()
    // A student reads the same record without the button.
    const student = await phone(openTab, logins.student, 'attendance')
    await student.page.getByText('Cancelled', { exact: true }).waitFor()
    assert.equal(await student.button('Ask for leave').count(), 0)
  })

  useCase(
    'PHN-05',
    'Write to a teacher and read alerts on the phone',
    async ({ openTab, call }) => {
      const { page, title, tap, sheet, press, fits } = await phone(
        openTab,
        logins.parent,
        'messages',
      )
      await press('New message')
      await sheet.getByLabel('To').selectOption(logins.teacher)
      await sheet.getByLabel('Subject').fill('Torch for Science')
      await sheet.getByLabel('Message').fill('Which size should we buy?')
      await sheet.getByRole('button', { name: 'Send message' }).click()
      await title('Torch for Science')
      const { token } = (
        await call('login', null, { school: 'maple', login: logins.teacher, password })
      ).data
      const { threads } = (await call('messages', token)).data
      const thread = threads.find((x) => x.subject === 'Torch for Science')
      await call('messages/' + thread.id, token, { id: randomUUID(), body: 'Any small torch.' })
      await page.reload()
      await page.getByText('Any small torch.').waitFor()
      await page.getByLabel('Write a reply').fill('Thank you.')
      await press('Send')
      await page.getByRole('listitem').filter({ hasText: 'Thank you.' }).waitFor()
      await fits('Conversation')
      await page.goto(origin + '/m?view=alerts')
      await press('Mark all read')
      await page.getByText('You are up to date').waitFor()
      await tap('Choose how you hear from school')
      await sheet.getByRole('switch', { name: 'Notice by In-app' }).uncheck()
      await sheet.getByRole('switch', { name: 'Notice by In-app', checked: false }).waitFor()
      await sheet.getByRole('button', { name: 'SMS' }).click()
      assert.ok(await sheet.getByRole('switch', { name: 'Notice by SMS' }).isDisabled())
      await fits('Alerts')
    },
  )

  useCase('PHN-06', 'Finish a lesson with its quiz on the phone', async ({ openTab }) => {
    const { page, title, tap, sheet, press, menu, fits } = await phone(openTab, logins.student)
    await menu('Lessons')
    await tap(/^S Science|^Science/)
    await tap(/Mirrors and reflection/)
    await page.getByRole('heading', { name: 'Mirrors and reflection', level: 2 }).waitFor()
    await fits('Lesson with a quiz')
    await press('Take the quiz')
    await title('Mirrors check')
    for (const [answer, next] of [
      ['30°', 'Next question'],
      ['A mirror is smooth', 'Next question'],
      ['It stops', 'Finish'],
    ]) {
      await page.locator('label', { hasText: answer }).click()
      await press(next)
    }
    await sheet.getByRole('button', { name: 'Hand in' }).click()
    await sheet.getByRole('heading', { name: 'Handed in' }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByText('Bouncing back is called reflection.').waitFor()
    await fits('Quiz answers')
  })

  useCase('PHN-07', 'Find your school with its code', async ({ openTab }) => {
    const tab = await openTab({ width: 390, height: 844 })
    const { page, press, alert, fits } = tab
    await page.goto(origin + '/m')
    await page.getByRole('heading', { name: 'Find your school' }).waitFor()
    await fits('School code')
    await findSchool(tab, 'ab')
    await alert('4 to 10 letters or numbers', page)
    await findSchool(tab, 'NOSUCH')
    await alert('No school uses that code', page)
    await findSchool(tab, 'cedar')
    await page.getByRole('heading', { name: 'Cedar Heights School' }).waitFor()
    await fits('Sign in')
    // Tanvi is at Maple Grove, so the same username does not work here.
    await signIn(tab, logins.student)
    await alert('Invalid login or password', page)
    await press('Change')
    await findSchool(tab, 'MAPLE')
    // The phone keeps the school, not the person.
    await page.getByRole('heading', { name: 'Maple Grove School' }).waitFor()
    await page.reload()
    await page.getByRole('heading', { name: 'Maple Grove School' }).waitFor()
    await signIn(tab, 'staff-maple')
    await alert('Invalid login or password', page)
    await signIn(tab, logins.student)
    await page.getByRole('heading', { name: 'Hello Tanvi' }).waitFor()
    await page.goto(origin + '/m?view=profile')
    await press('Sign out')
    await page.getByLabel('Username').waitFor()
  })

  useCase('PHN-08', 'Stay signed in inside the installed app', async ({ openTab }) => {
    // The files that go into the Android app, at the address that Android gives them.
    const app = 'https://localhost'
    const inside = (page) =>
      page.route(app + '/**', (route) => {
        const file = join('apps/mobile/dist-app', new URL(route.request().url()).pathname)
        return route.fulfill({
          path: existsSync(file) && !file.endsWith('/') ? file : 'apps/mobile/dist-app/index.html',
        })
      })
    const tab = await openTab({ width: 390, height: 844 })
    // Desktop Chrome asks before an https page may call this computer.
    await tab.page.context().grantPermissions(['local-network-access'])
    await inside(tab.page)
    await tab.page.goto(app)
    // A test build can be pointed at any server.
    await tab.page.getByText('Test build: change the server').click()
    await tab.page.getByLabel('Server address').fill('http://somewhere.example')
    await tab.press('Use this server')
    await tab.alert('Enter an https address', tab.page)
    await tab.page.getByLabel('Server address').fill(origin)
    await tab.press('Use this server')
    await tab.page.getByText('Now using ' + origin).waitFor()
    await findSchool(tab, 'maple')
    await signIn(tab, logins.parent)
    await tab.page.getByRole('heading', { name: 'Hello Suresh' }).waitFor()
    await tab.fits('Home')

    // Closed and opened again, as on the next day.
    const again = await tab.page.context().newPage()
    await inside(again)
    await tab.page.close()
    await again.goto(app)
    await again.getByRole('heading', { name: 'Hello Suresh' }).waitFor()
    // Without a connection it says so and keeps the sign-in.
    await again.route(origin + '/**', (route) => route.abort())
    await again.reload()
    await again.getByRole('alert').filter({ hasText: 'cannot be reached' }).waitFor()
    await again.unroute(origin + '/**')
    await again.getByRole('button', { name: 'Try again' }).click()
    await again.getByRole('heading', { name: 'Hello Suresh' }).waitFor()
    await again.getByRole('button', { name: /^Profile/ }).click()
    await again.getByRole('button', { name: 'Sign out' }).click()
    await again.getByLabel('Username').waitFor()
    await again.reload()
    await again.getByLabel('Username').waitFor()
  })
}
