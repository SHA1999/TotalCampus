import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { addFamilyDemo, logins } from '../../tools/learning-demo.mjs'
import { origin, password } from './harness.mjs'

// Lakshmi Iyer has two children at the school: Isha in Class 8 and Rohan in Class 5.
async function phone(openTab, view = '') {
  const tab = await openTab({ width: 390, height: 844 })
  const { page, press } = tab
  await page.goto(origin + '/m')
  await page.getByLabel('School code').fill('maple')
  await press('Continue')
  await page.getByLabel('Username').fill(logins.mother)
  await page.getByLabel('Password').fill(password)
  await press('Sign in')
  const menu = page.getByRole('navigation', { name: 'Main' })
  await menu.waitFor()
  if (view) await page.goto(origin + '/m?view=' + view)
  const title = (name) => page.getByRole('heading', { name, level: 1, exact: true }).waitFor()
  // The names in the green header.
  const child = (name) =>
    page.getByRole('group', { name: 'Child' }).last().getByRole('button', { name, exact: true })
  const card = (name) => page.getByRole('region', { name, exact: true })
  const sheet = page.getByRole('dialog')
  return { ...tab, menu, title, child, card, sheet }
}

export default function childrenUseCases(useCase) {
  useCase('FAM-01', 'See all children on one Home', async ({ openTab, call }) => {
    assert.equal((await addFamilyDemo(call)).added, true)
    assert.equal((await addFamilyDemo(call)).added, false)
    const { page, title, child, card, menu, fits } = await phone(openTab)
    await title('Hello Lakshmi')
    await card('Isha today').getByText('Label the parts of a cell').waitFor()
    await card('Rohan today').getByText('Draw your favourite leaf').waitFor()
    await page.getByRole('button', { name: /^Fees due by .*₹5,200/ }).waitFor()
    await fits('Home with two children')
    // The page under this one stays loaded, so the last line is the one on screen.
    const line = (text) => page.getByText(text, { exact: true }).last().waitFor()
    await child('Rohan Iyer').click()
    await page.getByText('Parent of Rohan, Grade 5-LMS').waitFor()
    // A page about one child names it, and switches to the other one without going back to Home.
    await menu.getByRole('button', { name: 'Results' }).click()
    await title('Results')
    await line('Rohan, Grade 5-LMS')
    await child('Isha Iyer').click()
    await line('Isha, Grade 8-LMS')
    await fits('Results of a child')
    // The page and the child stay after a reload.
    await page.reload()
    await line('Isha, Grade 8-LMS')
    await page.goto(origin + '/m')
    await child('All children').click()
    await card('Rohan today').waitFor()
  })

  useCase('FAM-02', 'Ask for leave for two children at once', async ({ openTab }) => {
    const { page, title, sheet, press, child, fits } = await phone(openTab, 'attendance')
    await title('Attendance')
    await press('Ask for leave')
    const who = sheet.getByRole('group', { name: 'Who is away' })
    await who.getByRole('checkbox', { name: 'Isha', checked: true }).waitFor()
    await who.getByRole('checkbox', { name: 'Rohan' }).click()
    await sheet.getByRole('heading', { name: 'Leave for Isha and Rohan' }).waitFor()
    await sheet.getByRole('button', { name: 'Family function' }).click()
    await fits('Leave for two children')
    await sheet.getByRole('button', { name: 'Send request' }).click()
    await sheet.getByText(/^Isha and Rohan, /).waitFor()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await page.getByText('Pending', { exact: true }).waitFor()
    await child('Rohan Iyer').click()
    await page.getByText('Pending', { exact: true }).waitFor()
  })

  useCase('FAM-03', 'Follow the bus of both children', async ({ openTab }) => {
    const { page, title, fits } = await phone(openTab, 'bus')
    await title('School bus')
    // They ride one bus to one stop, so there is one page and no list.
    await page.getByText('Isha and Rohan, morning and afternoon').waitFor()
    await page.getByText('Lake route', { exact: true }).waitFor()
    await fits('Bus of two children')
  })

  useCase('FAM-04', 'Look at both children in the portal and LMS', async ({ openTab }) => {
    const { page, signIn, app, press, choose, fits } = await openTab()
    await signIn(logins.mother)
    await app('Portal')
    await page.getByRole('heading', { name: '₹5,200 to pay for all children' }).waitFor()
    await page.getByRole('region', { name: 'Isha Iyer' }).getByText('1 piece to do').waitFor()
    await press('Open Rohan Iyer')
    await page.getByText(/^Rohan Iyer · Class 5 LMS/).waitFor()
    // LMS opens with the child who was chosen in the portal.
    await page.goto(origin + '/lms/classwork')
    await page.getByText(/^Rohan Iyer · Class 5 LMS/).waitFor()
    await choose(page, 'Student', 'Isha Iyer')
    await page.getByText('Label the parts of a cell').waitFor()
    await page.goto(origin + '/portal')
    await page.getByText(/^Isha Iyer · Class 8 LMS/).waitFor()
    await choose(page, 'Student', 'All children')
    await page.getByRole('region', { name: 'Rohan Iyer' }).waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('Portal with two children')
  })

  useCase('FAM-06', 'Tick who brought homework to school', async ({ openTab }) => {
    const { page, signIn, app, open, press, dialog, fits } = await openTab()
    await signIn(logins.teacher2)
    await app('LMS')
    await open('Classwork')
    await page.getByRole('link', { name: 'Label the parts of a cell' }).click()
    await page.getByText('0 of 1 brought it. Marks are optional.').waitFor()
    await page.getByRole('checkbox', { name: 'Isha Iyer brought it' }).click()
    await page.getByText('1 of 1 brought it. Marks are optional.').waitFor()
    await press('Add marks for Isha Iyer')
    await dialog.getByLabel('Marks out of 10').fill('9')
    await press('Save marks')
    await page.getByText('9 of 10', { exact: true }).waitFor()
    await fits('Homework ticked')

    const parent = await phone(openTab)
    await parent.child('Isha Iyer').click()
    await parent.press('Homework')
    await parent.page.getByText('Isha, 0 to do, 1 done').waitFor()
    await parent.press('Done 1')
    await parent.page.getByText('9 of 10', { exact: true }).waitFor()
  })

  useCase('FAM-07', 'Hand in homework for a small child as a parent', async ({ openTab }) => {
    const { page, title, child, sheet, press, fits } = await phone(openTab)
    await child('Rohan Iyer').click()
    await press('Homework')
    await page.getByText('Rohan, 1 to do, 0 done').waitFor()
    await page.getByText('Draw your favourite leaf').last().click()
    await title('Draw your favourite leaf')
    await page.getByRole('textbox', { name: 'Answer' }).fill('A leaf from the neem tree at home.')
    await fits('Homework handed in by a parent')
    await press('Hand in')
    await sheet.getByText('Handed in', { exact: true }).waitFor()
    await sheet.getByRole('button', { name: 'Back to classwork' }).click()

    const teacher = await openTab()
    await teacher.signIn(logins.teacher2)
    await teacher.app('LMS')
    await teacher.open('Classwork')
    await teacher.page.getByRole('link', { name: 'Draw your favourite leaf' }).click()
    await teacher.page.getByText(/by a parent/).waitFor()
  })

  useCase('FAM-05', 'Pay the fees of both children at once', async ({ openTab }) => {
    const { page, title, card, sheet, fits, press } = await phone(openTab, 'fees')
    await title('Fees')
    await page.getByText('All children, 2 bills to pay').waitFor()
    await card('Rohan').getByRole('checkbox').click()
    await page.getByRole('button', { name: 'Pay ₹3,000' }).waitFor()
    await card('Rohan').getByRole('checkbox').click()
    await fits('Fees of two children')
    await press('Pay ₹5,200')
    await sheet.getByRole('button', { name: 'Pay (test)' }).click()
    await sheet.getByText('Fees for Isha and Rohan.').waitFor()
    await sheet.getByRole('button', { name: 'Done' }).click()
    await page.getByText(/^Isha, Paid online/).waitFor()
    await page.getByText(/^Rohan, Paid online/).waitFor()
    await page.goto(origin + '/m')
    await page.getByRole('button', { name: /Nothing to pay/ }).waitFor()
  })

  useCase('FAM-08', 'Choose which news reaches the phone', async ({ openTab }) => {
    const office = await openTab()
    await office.app('ERP')
    await office.open('Notifications')
    await office.press(/edit Absence by Phone$/)
    // Every school shows the same words on a locked screen.
    await office.dialog.getByText('“{first} was absent today”').waitFor()
    assert.equal(await office.dialog.getByLabel('Message').count(), 0)
    await office.dialog.getByRole('checkbox', { name: 'Send this alert to families' }).click()
    await office.press('Save template')
    await office.closed()
    await office
      .button(/edit Absence by Phone$/)
      .getByText('Off', { exact: true })
      .waitFor()

    const { page, title, press, sheet, fits } = await phone(openTab, 'alerts')
    await title('Alerts')
    await press('Choose how you hear from school')
    await sheet.getByRole('button', { name: 'Phone', exact: true }).click()
    const near = sheet.getByRole('switch', { name: 'Bus near by Phone' })
    assert.equal(await near.isChecked(), true)
    assert.ok(await sheet.getByRole('switch', { name: 'Absence by Phone' }).isDisabled())
    await fits('How a parent hears from school')
    await near.click()
    await page.reload()
    await press('Choose how you hear from school')
    await sheet.getByRole('button', { name: 'Phone', exact: true }).click()
    assert.equal(await near.isChecked(), false)
  })

  useCase('FAM-09', 'Invite the other parent', async ({ openTab }) => {
    const office = await openTab()
    await office.app('ERP')
    await office.open('Students')
    await office.page
      .getByPlaceholder(/Search/)
      .first()
      .fill('Rohan Iyer')
    await office.press('Open student record for Rohan Iyer')
    const { dialog } = office
    await office.press('Add guardian')
    await dialog.getByLabel('Guardian name').fill('Mahesh Iyer')
    await dialog.getByLabel('Mobile number').fill('9811100077')
    await dialog.getByLabel('Relationship').fill('Father')
    await office.press('Add guardian')
    const father = dialog.getByRole('article', { name: 'Guardian Mahesh Iyer' })
    await father.getByRole('button', { name: 'Verify guardian' }).click()
    await father.getByRole('button', { name: 'Invite parent' }).click()
    await father.getByRole('group', { name: 'Sign-in details for Mahesh Iyer' }).waitFor()
    // The message goes out by itself. The office can also copy it, for a parent at the counter.
    await father
      .getByText(/Not sent|Sending|Sent|Not delivered/)
      .first()
      .waitFor()
    await office.page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await father.getByRole('button', { name: 'Copy message' }).click()
    await father.getByText('Message copied').waitFor()
    const words = await office.page.evaluate(() => navigator.clipboard.readText())
    assert.match(words, /^Dear Mahesh Iyer, your sign-in for Maple Grove School is ready/)
    const link = new URL(words.match(/https?:\S+/)[0])
    const login = await father.getByText(/^parent-\d{6}$/).innerText()
    await office.page.setViewportSize({ width: 390, height: 844 })
    await office.fits('Invitation')

    const { page, press } = await openTab({ width: 390, height: 844 })
    await page.goto(origin + link.pathname + link.search)
    await page.getByLabel('Last four digits of your mobile number').fill('0077')
    await press('Show my sign-in details')
    const mine = page.getByRole('region', { name: 'Sign-in for Mahesh Iyer' })
    const made = await mine.locator('dd').nth(1).innerText()
    await page.goto(origin + '/m')
    await page.getByLabel('School code').fill('maple')
    await press('Continue')
    await page.getByLabel('Username').fill(login)
    await page.getByLabel('Password').fill(made)
    await press('Sign in')
    await page.getByRole('heading', { name: 'Hello Mahesh' }).waitFor()
    // The record follows him, and the link is gone once he has opened it.
    await office.press('Done')
    await office.press('Open student record for Rohan Iyer')
    await father.getByText(login).waitFor()
    await father.getByText('Signed in', { exact: true }).waitFor()
    assert.equal(await father.getByRole('button', { name: 'Copy message' }).count(), 0)
  })

  useCase('FAM-12', 'Follow the sign-in details of every family', async ({ openTab }) => {
    const { app, open, press, page, dialog, fits } = await openTab()
    await app('ERP')
    await open('Students')
    await press('Sign-ins')
    await dialog.getByRole('heading', { name: 'Student and parent sign-ins' }).waitFor()
    await dialog.getByLabel('Search sign-ins').fill('Mahesh')
    const row = dialog.getByRole('listitem').filter({ hasText: 'Mahesh Iyer' })
    await row.getByText('Parent of Rohan Iyer').waitFor()
    await row.getByText('Signed in', { exact: true }).waitFor()
    // He lost his password, so the office sends new details. The old password works until he opens them.
    await row.getByRole('button', { name: 'Send new sign-in details to Mahesh Iyer' }).click()
    await dialog.getByText('New sign-in details are on their way to Mahesh Iyer.').waitFor()
    await row
      .getByText(/Sending|Sent|Not delivered/)
      .first()
      .waitFor()
    await press('Not signed in')
    await dialog.getByText('No sign-in matches.').waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('Sign-ins')
  })

  useCase('FAM-13', 'Print sign-in slips for a class', async ({ openTab, call }) => {
    // Two students from the old system, in a new section. Neither has a sign-in or an email address.
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    const send = async (path, body) => {
      const { status, data } = await call(path, admin, body)
      assert.ok([200, 201].includes(status), JSON.stringify(data))
      return data
    }
    const today = new Date(Date.now() + 5.5 * 3600000)
    const year = today.getUTCFullYear() - (today.getUTCMonth() < 3 ? 1 : 0)
    const branch = (await call('school/branches', admin)).data.find((b) => b.active)
    const room = {
      id: randomUUID(),
      year,
      grade: 12,
      name: 'SLIP',
      capacity: 10,
      branchId: branch.id,
    }
    await send('erp/sections', room)
    const student = 'Aarav Menon'
    for (const [i, name] of [student, 'Diya Menon'].entries()) {
      const family = {
        guardian: 'Latha Menon',
        relationship: 'Mother',
        phone: '9811100091',
        email: '',
      }
      const row = { student: name, birthDate: `${year - 17}-06-15`, grade: 'Class 12', ...family }
      await send('imports', {
        kind: 'students',
        rows: [row],
        commit: true,
        requestId: randomUUID(),
      })
      const { rows } = (await call('students?q=' + encodeURIComponent(name), admin)).data
      const place = { sectionId: room.id, roll: i + 1, version: 0 }
      await send(`students/${rows[0].id}/placement`, place)
    }

    const { app, open, press, page, dialog, fits, printed, choose, button } = await openTab()
    await app('ERP')
    await open('Students')
    await press('Sign-ins')
    await press('Print slips for a class')
    await dialog.getByRole('heading', { name: 'Print sign-in slips' }).waitFor()
    await choose(dialog, 'Section', `Class 12 · SLIP · ${year}–${String(year + 1).slice(-2)}`)
    const row = dialog.getByRole('listitem').filter({ hasText: student })
    await row.waitFor()
    await page.setViewportSize({ width: 390, height: 844 })
    await fits('Sign-in slips')
    await page.setViewportSize({ width: 1440, height: 1000 })
    const words = '2 slips'
    await printed(() => button('Print ' + words).click(), 'For the family of ' + student)
    const paper = await page.evaluate(() => window.printedText)
    await dialog.getByText(words + ' made.', { exact: false }).waitFor()
    await row.getByText('Slip printed', { exact: true }).waitFor()
    // The printer failed, so the same slips are printed again.
    await printed(() => button('Print again').click(), 'For the family of ' + student)
    assert.equal(await page.evaluate(() => window.printedText), paper)
    const mine = paper.slice(paper.indexOf('For the family of ' + student))
    const login = mine.match(/[A-Z][A-Z0-9]*-\d{4}-\d{4,}/)[0]
    const made = mine.match(/([A-Z][a-z]+-){2}\d{4}-[A-Z][a-z]+/)[0]
    const pupil = await openTab()
    await pupil.signIn(login, made)
    await pupil.page.getByRole('button', { name: 'Open Portal', exact: true }).waitFor()
  })

  useCase('FAM-10', 'Switch between my children and my work', async ({ openTab, call }) => {
    const admin = (await call('demo', null, { school: 'maple' })).data.token
    const person = { action: 'staff', login: 'kavyarao', name: 'Kavya Rao', active: true, password }
    const saved = await call('crm', admin, {
      ...person,
      role: 'Education User',
      additional: ['Parent'],
    })
    assert.equal(saved.status, 201, JSON.stringify(saved.data))
    const { rows } = (await call('students?q=Tanvi', admin)).data
    const record = async (body) => {
      const change = { requestId: randomUUID(), ...body }
      const done = await call('erp/students/' + rows[0].studentId, admin, change)
      assert.ok([200, 201].includes(done.status), JSON.stringify(done.data))
      return done.data.guardians.find((x) => x.name === 'Kavya Rao')
    }
    const relationship = 'Aunt'
    const contact = { name: 'Kavya Rao', phone: '9811100078', email: '', relationship }
    const { id: guardianId, linkVersion } = await record({ action: 'create', ...contact })
    const link = { guardianId, relationship, linkVersion, status: 'Verified' }
    await record({ action: 'relationship', ...link })
    await record({ action: 'portal', guardianId, login: 'kavyarao', current: null })

    const { page, press, fits } = await openTab({ width: 390, height: 844 })
    await page.goto(origin + '/m')
    await page.getByLabel('School code').fill('maple')
    await press('Continue')
    await page.getByLabel('Username').fill('kavyarao')
    await page.getByLabel('Password').fill(password)
    await press('Sign in')
    await page.getByRole('heading', { name: 'Hello Kavya' }).waitFor()
    const sides = page.getByRole('group', { name: 'My children or my work' }).last()
    await fits('My children')
    await sides.getByRole('button', { name: 'My work' }).click()
    await page.getByRole('heading', { name: 'School buses' }).waitFor()
    await fits('My work')
    // The phone remembers the side.
    await page.reload()
    await page.getByRole('heading', { name: 'School buses' }).waitFor()
    await sides.getByRole('button', { name: 'My children' }).click()
    await page.getByRole('heading', { name: 'Hello Kavya' }).waitFor()
    await page.getByRole('navigation', { name: 'Main' }).waitFor()
  })

  useCase('FAM-11', 'Keep two schools in one app', async ({ openTab, call }) => {
    const admin = (await call('demo', null, { school: 'cedar' })).data.token
    const person = { action: 'staff', login: 'cedarmother', name: 'Lakshmi Iyer', active: true }
    const saved = await call('crm', admin, { ...person, password, role: 'Education User' })
    assert.equal(saved.status, 201, JSON.stringify(saved.data))

    const { page, title, press, fits, card } = await phone(openTab, 'profile')
    await title('Lakshmi Iyer')
    await press(/^Add another school/)
    await title('Add another school')
    await fits('Add another school')
    // Going back leaves everything as it was.
    await press('Cancel')
    await page.getByRole('navigation', { name: 'Main' }).waitFor()
    await page.goto(origin + '/m?view=profile')
    await press(/^Add another school/)
    await page.getByLabel('School code').fill('cedar')
    await press('Continue')
    await title('Cedar Heights School')
    await fits('Sign in at another school')
    // Maple Grove is still signed in.
    await card('Signed in on this phone').getByRole('button').click()
    await page.getByRole('navigation', { name: 'Main' }).waitFor()
    await page.goto(origin + '/m?view=profile')
    await card('My schools')
      .getByRole('button', { name: /Cedar Heights School/ })
      .click()
    await page.getByLabel('Username').fill('cedarmother')
    await page.getByLabel('Password').fill(password)
    await press('Sign in')
    await title('School buses')
    await page.getByText('Cedar Heights School').first().waitFor()
    await fits('Two schools')
    await page.reload()
    await title('School buses')
    // No second sign-in on the way back.
    await card('My schools')
      .getByRole('button', { name: /Maple Grove School/ })
      .click()
    await page.getByRole('navigation', { name: 'Main' }).waitFor()
    await page.goto(origin + '/m?view=profile')
    await fits('Profile with two schools')
    // Signing out of one opens the other.
    await press('Sign out of Maple Grove School')
    await title('School buses')
    assert.equal(await page.getByText('Maple Grove School').count(), 0)
  })
}
