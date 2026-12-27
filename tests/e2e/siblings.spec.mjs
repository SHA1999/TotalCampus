import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { nameParents, schools } from './data.mjs'
import { origin } from './harness.mjs'

// One child is one student, and one parent is one record. Cedar Heights asks for no documents and
// has no admission fee, so a case goes from the family's form to the student.
// See docs/admission-onboarding.md, "The same child and the same parent".
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const rohit = { name: 'Rohit Kapoor', relationship: 'Father', phone: '9833300201' }
const slow = { timeout: 20_000 }

async function app(openTab, name, section) {
  const tab = await openTab()
  await tab.school(schools.cedar)
  await tab.app(name)
  await tab.open(section)
  return tab
}
async function admin(call) {
  const { data } = await call('demo', null, { school: 'cedar' })
  return async (path, body) => {
    const result = await call(path, data.token, body)
    assert.ok([200, 201].includes(result.status), path + ' ' + JSON.stringify(result.data))
    return result.data
  }
}
// A child who is a student already.
async function enrolled(ask, seed, student, guardian, birthDate) {
  const id = randomUUID()
  await ask('enquiries', {
    id,
    student,
    guardian: guardian.name,
    phone: guardian.phone,
    source: 'Referral',
    email: '',
    grade: 5,
    followUp: null,
    note: '',
    profile: {
      birthDate,
      previousSchool: '',
      academicYear: '',
      relationship: guardian.relationship,
      alternatePhone: '',
      city: '',
      address: '',
      temperature: 'Hot',
      campaign: '',
      interests: '',
    },
  })
  await seed(id, 'cedar')
}
// Fills in and sends the form the family has open.
async function sendForm(ask, id, name, birthDate, guardian) {
  const { version } = await ask('onboarding/' + id)
  const { link } = await ask('onboarding/' + id, { action: 'fill_in', version })
  const session = decodeURIComponent(link.split('#s=')[1])
  const form = async (path, body) => {
    const res = await fetch(origin + '/api/public/onboarding/cedar/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-onboarding-session': session, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
    const data = await res.json()
    assert.ok(res.ok, JSON.stringify(data))
    return data
  }
  await form('draft', {
    version: (await form('case')).version,
    draft: {
      student: { name, birthDate, gender: 'Female', identityNumber: '' },
      parents: {
        mother: guardian.relationship === 'Mother' ? guardian.name : '',
        father: guardian.relationship === 'Father' ? guardian.name : '',
      },
      guardians: [{ email: '', occupation: '', ...guardian }],
      address: '12 Lake Road, Pune',
      previousSchool: { name: '', lastGrade: '', board: '' },
      admissionType: 'New',
      medical: '',
    },
  })
  await form('submit', { consent: true, version: (await form('case')).version })
}
// Opens a case at the desk through the page and returns its ID.
async function walkIn(tab, name, guardian, phone, grade = 'Class 3') {
  const { dialog, press, choose, page } = tab
  await press('Admit a walk-in')
  await dialog.getByLabel('Student name').fill(name)
  await choose(dialog, 'Class', grade)
  await nameParents(tab, dialog, { father: guardian })
  await dialog.getByLabel('Mobile number').fill(phone)
  const known = dialog.getByRole('status')
  return {
    known,
    open: async () => {
      const saved = page.waitForResponse((r) => r.url().endsWith('/onboarding/walk-in'))
      await press('Open admission case')
      const { id } = await (await saved).json()
      await dialog.getByText(/opened at the desk/).waitFor(slow)
      return id
    },
  }
}
async function approve(tab) {
  // The form was sent outside this page, so the case is read again until it can be approved.
  await tab.dialog.getByRole('combobox', { name: 'Next step', exact: true }).waitFor(slow)
  await tab.choose(tab.dialog, 'Next step', 'Approve this admission')
  await tab.dialog.getByLabel('Admit without an admission fee').check()
  await tab.press('Approve this admission')
}
const family = (tab) => tab.dialog.getByRole('region', { name: 'Family', exact: true })

export default function siblingUseCases(useCase) {
  useCase(
    'ONB-11',
    'See the parent the school already knows while admitting a second child',
    async ({ openTab, call, seed }) => {
      const ask = await admin(call)
      await enrolled(ask, seed, 'Meher Kapoor', rohit, '2015-05-04')
      const tab = await app(openTab, 'CRM', 'Admissions')
      const { dialog, press } = tab
      const { known, open } = await walkIn(tab, 'Kabir Kapoor', 'Rohit', rohit.phone)
      await known.getByText('This number belongs to Rohit Kapoor').waitFor()
      await known.getByText(/^Meher Kapoor.*Class 5/).waitFor()
      // Another number is somebody else.
      await dialog.getByLabel('Mobile number').fill('9833300299')
      await known.waitFor({ state: 'detached' })
      await dialog.getByLabel('Mobile number').fill(rohit.phone)
      await press('Different person')
      await known.getByText('You are asked once more').waitFor()
      await press('Cancel')
      await tab.closed()
      const again = await walkIn(tab, 'Kabir Kapoor', 'Rohit', rohit.phone)
      await press('Use this parent')
      await again.known.getByText('This child joins the children of Rohit Kapoor').waitFor()
      assert.equal(
        await dialog.getByRole('textbox', { name: 'Father’s name' }).inputValue(),
        rohit.name,
      )
      const id = await again.open()
      await family(tab).getByText(`${rohit.phone} belongs to Rohit Kapoor`).waitFor()
      // The parent was chosen by staff, so the form raises no question.
      await sendForm(ask, id, 'Kabir Kapoor', '2019-02-11', rohit)
      await approve(tab)
      await dialog.getByText('Brothers and sisters:').waitFor(slow)
      await family(tab)
        .getByText(/^Meher Kapoor/)
        .waitFor()
      // The New lead form shows the same.
      await tab.page.keyboard.press('Escape')
      await tab.closed()
      await tab.open('Leads')
      await press('New lead')
      await dialog.getByLabel('Phone number').fill(rohit.phone)
      await dialog.getByRole('status').getByText('This number belongs to Rohit Kapoor').waitFor()
      await dialog
        .getByRole('status')
        .getByText(/^Kabir Kapoor/)
        .waitFor()
      // The student record names the brother.
      await tab.page.keyboard.press('Escape')
      await tab.switchApp('ERP')
      await tab.open('Students')
      await tab.button('Open student record for Meher Kapoor').press('Enter')
      await dialog.getByText('Brothers and sisters').waitFor()
      await dialog.getByText(/^Kabir Kapoor/).waitFor()
    },
  )

  useCase(
    'ONB-12',
    'Say whether a child on the form is a student already',
    async ({ openTab, call, seed }) => {
      const ask = await admin(call)
      const father = { name: 'Imran Sheikh', relationship: 'Father', phone: '9833300202' }
      await enrolled(ask, seed, 'Sana Sheikh', father, '2017-08-08')
      const tab = await app(openTab, 'CRM', 'Admissions')
      const { dialog, press } = tab
      const id = await (await walkIn(tab, 'Sara Sheikh', father.name, father.phone)).open()
      await sendForm(ask, id, 'Sara Sheikh', '2017-08-08', father)
      const child = dialog.getByRole('group', { name: 'Same child as Sana Sheikh' })
      const parent = dialog.getByRole('group', { name: 'Same parent as Imran Sheikh' })
      await child.waitFor(slow)
      await child.getByText('Same birth date').waitFor()
      // Nothing is approved before the questions are answered.
      await tab.choose(dialog, 'Next step', 'Approve this admission')
      assert.ok(await tab.button('Approve this admission').isDisabled())
      await child.getByRole('button', { name: 'Same child', exact: true }).click()
      await child.getByText('This admission is cancelled').waitFor()
      await child.getByRole('button', { name: 'Back' }).click()
      await child.getByRole('button', { name: 'Different child' }).click()
      await child.getByLabel('Note (optional)').fill('Twins')
      await child.getByRole('button', { name: 'Save: different child' }).click()
      await family(tab).getByText('Twins').waitFor(slow)
      await parent.getByRole('button', { name: 'Same parent' }).click()
      await parent.getByRole('button', { name: 'Save: same parent' }).click()
      await parent.waitFor({ state: 'detached', ...slow })
      await approve(tab)
      await dialog.getByText('Brothers and sisters:').waitFor(slow)
    },
  )

  useCase('ONB-13', 'Bring back a child who left the school', async ({ openTab, call, seed }) => {
    const ask = await admin(call)
    const mother = { name: 'Leena Pillai', relationship: 'Mother', phone: '9833300203' }
    await enrolled(ask, seed, 'Nikhil Pillai', mother, '2016-03-21')
    const { rows } = await ask('students?q=Nikhil+Pillai')
    const [before] = rows
    const section = randomUUID()
    // The year the desk admits for, so the child comes back to the class they left.
    const { year } = await ask('onboarding')
    await ask('erp/sections', {
      id: section,
      year,
      grade: 5,
      name: 'BACK',
      capacity: 30,
    })
    await ask('students/' + before.id + '/placement', { sectionId: section, roll: 1, version: 0 })
    await ask('erp/withdrawals', {
      studentId: before.studentId,
      leftOn: today,
      reason: 'Moved to another city',
      conduct: 'Good',
    })
    const tab = await app(openTab, 'CRM', 'Admissions')
    const { dialog, press } = tab
    const desk = await walkIn(tab, 'Nikhil Pillai', mother.name, mother.phone, 'Class 5')
    await desk.known.getByText(/Nikhil Pillai.* was a student here/).waitFor()
    const id = await desk.open()
    await sendForm(ask, id, 'Nikhil Pillai', '2016-03-21', mother)
    const child = dialog.getByRole('group', { name: 'Same child as Nikhil Pillai' })
    await child.waitFor(slow)
    await child.getByRole('button', { name: 'Same child', exact: true }).click()
    await child.getByText('Nikhil Pillai comes back').waitFor()
    await child.getByRole('button', { name: 'Save: same child' }).click()
    await dialog.getByText('This child comes back and keeps the student record').waitFor(slow)
    await approve(tab)
    await dialog.getByText('Admitted', { exact: true }).first().waitFor(slow)
    const after = await ask('students?q=Nikhil+Pillai')
    assert.deepEqual(
      after.rows.map((s) => s.studentId),
      [before.studentId],
    )
  })

  useCase('STU-13', 'Join the repeated records of one parent', async ({ openTab, call, seed }) => {
    const ask = await admin(call)
    const tara = { name: 'Tara Dutta', relationship: 'Mother', phone: '9833300204' }
    await enrolled(ask, seed, 'Ira Dutta', tara, '2014-01-09')
    await enrolled(ask, seed, 'Neel Dutta', tara, '2016-06-30')
    const tab = await app(openTab, 'ERP', 'Students')
    const { dialog, page } = tab
    await page.getByRole('button', { name: /^Repeated parents \(\d+\)$/ }).click()
    const card = dialog.getByRole('article', { name: 'Tara Dutta' })
    await card.getByText('Ira Dutta').waitFor()
    await card.getByText('Neel Dutta').waitFor()
    await tab.press('Join the records of Tara Dutta')
    await card.waitFor({ state: 'detached', ...slow })
    await tab.press('Done')
    await tab.closed()
    await tab.button('Open student record for Ira Dutta').press('Enter')
    await dialog.getByText(/^Neel Dutta/).waitFor()
    await dialog.getByText('Linked to 2 students').waitFor()
  })
}
