import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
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

// Opens the phone app at phone size and signs in.
async function enter(openTab, login, options = {}) {
  const tab = await openTab({ width: 390, height: 844, ...options })
  await tab.page.goto(origin + '/m')
  await findSchool(tab, 'maple')
  await signIn(tab, login)
  return tab
}
// The same as someone from the learning demo family, who has a menu.
async function phone(openTab, login, view = '') {
  const tab = await enter(openTab, login)
  const { page } = tab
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
    await title('Timetable')
    await menu('Classwork')
    await tap(/Fractions worksheet/)
    await title('Fractions worksheet')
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
    await page.getByRole('radio', { name: 'Yes' }).click()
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
    const grip = await page.getByTestId('grip').boundingBox()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 10)
    await page.mouse.down()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 200, { steps: 6 })
    await page.mouse.up()
    await sheet.waitFor({ state: 'hidden' })
    await press('Ask for leave')
    await sheet.getByRole('button', { name: 'Not well' }).click()
    // What is filled in is only thrown away after a question.
    page.once('dialog', (question) => question.dismiss())
    await sheet.getByRole('button', { name: 'Close' }).click()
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
      await sheet.getByRole('radio', { name: /Science/ }).click()
      await sheet.getByLabel('Subject').fill('Torch for Science')
      await sheet.getByRole('textbox', { name: 'Message' }).fill('Which size should we buy?')
      await sheet.getByRole('button', { name: 'Send message' }).click()
      await title('Torch for Science')
      const { token } = (
        await call('login', null, { school: 'maple', login: logins.teacher, password })
      ).data
      const { threads } = (await call('messages', token)).data
      const thread = threads.find((x) => x.subject === 'Torch for Science')
      await call('messages/' + thread.id, token, { id: randomUUID(), body: 'Any small torch.' })
      await page.reload()
      await page
        .getByRole('list', { name: 'Messages' })
        .getByText('Any small torch.', { exact: true })
        .waitFor()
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
      await page.getByRole('radio', { name: answer }).click()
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

  useCase('PHN-08', 'Come back after the connection drops', async ({ openTab }) => {
    const { page, title, press } = await phone(openTab, logins.parent)
    await title('Hello Suresh')
    // Without a connection it says so and keeps the sign-in.
    await page.route(origin + '/api/**', (route) => route.abort())
    await page.reload()
    await page.getByRole('alert').filter({ hasText: 'cannot be reached' }).waitFor()
    await page.unroute(origin + '/api/**')
    await press('Try again')
    await title('Hello Suresh')
    await page.getByRole('button', { name: /^Profile/ }).click()
    await press('Sign out')
    await page.getByLabel('Username').waitFor()
    await page.reload()
    await page.getByLabel('Username').waitFor()
  })

  useCase('PHN-09', 'See the school events on Home', async ({ openTab, call }) => {
    const { page, title, menu, sheet, fits } = await phone(openTab, logins.parent)
    await title('Hello Suresh')
    const events = page.getByRole('region', { name: 'Upcoming events' })
    const first = events.getByRole('button', { name: 'Inter-house sports day, Tomorrow' })
    await first.click()
    await sheet.getByText(/^Races, relays and tug of war/).waitFor()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await sheet.waitFor({ state: 'hidden' })
    for (const name of [/^Science exhibition/, /^Annual day celebration/])
      await events.getByRole('button', { name }).waitFor()
    await fits('Home with events')
    // A short title and text make the banner no smaller than a long one.
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    const eventOn = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(
      new Date(),
    )
    const short = { title: 'Carols', body: 'In the hall', audience: 'Families', kind: 'Event' }
    const added = await call('erp/notices', admin, {
      id: randomUUID(),
      ...short,
      grade: 7,
      starts: eventOn,
      ends: eventOn,
      pinned: false,
      eventOn,
      active: true,
      version: 0,
    })
    assert.equal(added.status, 201, JSON.stringify(added.data))
    await page.reload()
    await events.getByRole('button', { name: 'Carols, Today' }).waitFor()
    const heights = await events
      .getByRole('button')
      .evaluateAll((all) => all.map((x) => Math.round(x.getBoundingClientRect().height)))
    assert.ok(heights.length >= 4)
    assert.equal(new Set(heights).size, 1, heights.join(', '))
    // The menu item of the open screen goes back to the top.
    const scrolled = () =>
      page.getByRole('main').evaluateAll((all) => Math.max(...all.map((x) => x.scrollTop)))
    await page.mouse.move(195, 400)
    await page.mouse.wheel(0, 300)
    await page.waitForTimeout(300)
    assert.ok((await scrolled()) > 0)
    await menu('Home')
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[role=main]')].every((x) => x.scrollTop === 0),
    )
    // Once the school takes an event away, its banner goes too.
    const { notices } = (await call('erp/notices', admin)).data
    for (const x of notices.filter((x) => x.kind === 'Event'))
      await call('erp/notices', admin, { ...x, active: false })
    await page.reload()
    await title('Hello Suresh')
    await page.getByRole('region', { name: 'My school' }).waitFor()
    await page.getByRole('status', { name: /^Opening/ }).waitFor({ state: 'detached' })
    assert.equal(await events.count(), 0)
  })

  useCase('PHN-10', 'Follow the school bus on a live map', async ({ openTab }) => {
    const at = (latitude, longitude) => ({ latitude, longitude })
    const parent = await phone(openTab, logins.parent, 'bus')
    const map = (tab) => tab.page.frameLocator('iframe').locator('canvas')
    // Without a bus on the road there is a time and no map.
    await parent.title('School bus')
    await parent.page.getByText(/^(Next bus starts|Not started yet)/).waitFor()
    assert.equal(await parent.page.locator('iframe').count(), 0)

    // The driver starts by mistake in another city, and then at the school.
    const driver = await enter(openTab, logins.driver, {
      geolocation: at(15.2, 77),
      permissions: ['geolocation'],
    })
    await driver.page.getByRole('heading', { name: 'Hello Raju' }).waitFor()
    await driver.fits('Driver')
    await driver.page.getByRole('button', { name: 'Start afternoon trip' }).click()
    await driver.page.getByRole('heading', { name: 'Film Nagar', level: 1 }).waitFor()
    await driver.page.getByText('Sharing', { exact: true }).waitFor()
    // The driver can leave the map and come back while the trip goes on.
    await driver.page.getByRole('button', { name: 'Back' }).click()
    await driver.page.getByText('Afternoon bus on the road').waitFor()
    await driver.page.getByRole('button', { name: 'Open the trip' }).click()
    await driver.page.getByText('Sharing', { exact: true }).waitFor()

    // The parent's page turns into the map by itself.
    const slow = { timeout: 25_000 }
    await map(parent).waitFor(slow)
    await driver.page
      .getByText(/^You are far from the drop point Film Nagar, about \d+ km/)
      .waitFor()
    await parent.page.getByRole('heading', { name: 'Bus far away' }).waitFor(slow)
    await parent.page.getByText(/^It is still far from the drop point Darga Road/).waitFor()
    await driver.page.context().setGeolocation(at(17.4319, 78.4073))
    await parent.page.getByRole('heading', { name: /^\d+ min away$/ }).waitFor(slow)
    await parent.page.getByText(/^1 stop before yours, [\d.]+ km, about /).waitFor()
    await parent.page.frameLocator('iframe').getByText('Your stop').waitFor()

    // At the first stop, only the child's own stop is ahead.
    await driver.page.context().setGeolocation(at(17.4151, 78.4038))
    await driver.page.getByRole('heading', { name: 'Darga Road', level: 1 }).waitFor(slow)
    await parent.page.getByText(/^Your stop is next/).waitFor(slow)
    // A teacher sees every bus of the school.
    const teacher = await enter(openTab, logins.teacher)
    await teacher.page.getByRole('heading', { name: 'On the road now' }).waitFor()
    await teacher.page.getByRole('button', { name: /Lake route/ }).click()
    await map(teacher).waitFor()
    await teacher.page.getByRole('heading', { name: 'Next: Darga Road' }).waitFor()

    // The driver can also tap a stop, and then finishes the trip.
    await driver.page.getByRole('button', { name: 'Reached Darga Road' }).click()
    await parent.page.getByRole('heading', { name: 'At your stop' }).waitFor(slow)
    await driver.page.getByRole('button', { name: 'Finish trip' }).click()
    await driver.dialog.getByRole('button', { name: 'Finish trip' }).click()
    await driver.page.getByRole('heading', { name: 'Hello Raju' }).waitFor()
    await parent.page.getByText(/^(Next bus starts|Not started yet)/).waitFor(slow)
    assert.equal(await parent.page.locator('iframe').count(), 0)
  })

  useCase('PHN-11', 'Open what an alert is about', async ({ openTab, call }) => {
    const login = async (name) =>
      (await call('login', null, { school: 'maple', login: name, password })).data.token
    const ok = async (...request) => {
      const { status, data } = await call(...request)
      assert.ok(status < 400, JSON.stringify(data))
      return data
    }
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    const suresh = await login(logins.parent)
    const { today, children } = await ok('portal', suresh)
    await ok('portal/notifications/preferences', suresh, {
      event: 'Notice',
      channel: 'In-app',
      enabled: true,
    })
    // In the school year that ends in March, also from January on.
    const day = `${Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) > 3 ? 1 : 0)}-03-31`
    const leave = { id: randomUUID(), from: day, to: day, reason: 'Family visit' }
    await ok(`portal/students/${children[0].id}/leave`, suresh, leave)
    await ok('erp/leave/' + leave.id, admin, { status: 'Rejected', version: 1 })
    const alerted = async (match) => {
      for (let i = 0; i < 40; i++) {
        const { notifications } = await ok('portal/notifications', suresh)
        const found = notifications.find(match)
        if (found) return found
        await new Promise((done) => setTimeout(done, 250))
      }
      throw Error('The alert did not arrive')
    }
    await alerted((x) => x.event === 'Leave decision' && x.body.includes('rejected'))
    const notice = {
      id: randomUUID(),
      title: 'Bring a sweater',
      body: 'The hall is cold this week. '.repeat(12) + 'Lunch is at noon.',
      audience: 'Families',
      grade: null,
      starts: today,
      ends: null,
      active: true,
      version: 0,
    }
    await ok('erp/notices', admin, notice)
    await alerted((x) => x.subject === notice.title)

    const { page, title, tap, sheet, fits } = await phone(openTab, logins.parent)
    // The newest unread alert on Home opens at once, without the list of alerts.
    await title('Hello Suresh')
    await tap(/^Bring a sweater/)
    await sheet.getByText(/Lunch is at noon\.$/).waitFor()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await sheet.waitFor({ state: 'hidden' })
    await title('Hello Suresh')

    // The alert still has its text after the school took the notice away.
    const { notices } = await ok('erp/notices', admin)
    await ok('erp/notices', admin, {
      ...notices.find((x) => x.id === notice.id),
      active: false,
    })
    await page.goto(origin + '/m?view=alerts')
    await tap(/^Bring a sweater/)
    await sheet.getByText(/Lunch is at noon\.$/).waitFor()
    await fits('A notice from an alert')
    await sheet.getByRole('button', { name: 'Done' }).click()
    await sheet.waitFor({ state: 'hidden' })
    await title('Alerts')
    await tap(/^Bring a sweater/)
    await sheet.getByRole('button', { name: 'See all notices' }).click()
    await title('Notices')
    await page.goBack()
    await title('Alerts')

    // Every other alert opens the screen it is about.
    const screens = {
      'Leave decision': 'Attendance',
      'Payment receipt': 'Fees',
      'Fee due': 'Fees',
      'Result published': 'Results',
      Absence: 'Attendance',
      Message: 'Messages',
    }
    const { notifications } = await ok('portal/notifications', suresh)
    for (const [event, screen] of Object.entries(screens)) {
      const alert = notifications.find((x) => x.event === event)
      if (!alert) continue
      await page.goto(origin + '/m?view=alerts')
      await title('Alerts')
      await page
        .getByRole('button')
        .filter({ hasText: alert.subject })
        .filter({ hasText: alert.body.slice(0, 40) })
        .first()
        .click()
      await title(screen)
    }
    assert.ok(['Leave decision', 'Message'].every((x) => notifications.some((y) => y.event === x)))
  })
}
