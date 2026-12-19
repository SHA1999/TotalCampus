// Adds one fictional class with lessons and classwork to the running local demo.
// Usage: pnpm demo:learning [maple|cedar]
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

// Sample sign-ins for the loopback demo only.
export const password = 'samplepassphrase123'
export const logins = {
  teacher: 'demoteacher',
  student: 'demostudent',
  classmate: 'democlassmate',
  parent: 'demoparent',
}
const section = 'LMS'
const grade = 7
const dates = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })

// `call` sends one API request and returns { status, data }.
export async function addLearningDemo(call, school = 'maple') {
  const send = async (path, token, body, method) => {
    const { status, data } = await call(path, token, body, method)
    if (status >= 400) throw Error(`${path}: ${data.message}`)
    return data
  }
  const admin = (await send('demo', null, { school })).token
  const today = dates.format(new Date())
  const shift = (days) =>
    new Date(Date.parse(today + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10)
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
  const { sections } = await send('workspace', admin)
  if (sections.some((s) => s.name === section && s.grade === grade && s.year === year))
    return { added: false, school }

  const member = async (login, name, role) => {
    const person = { action: 'staff', login, name, active: true, password, role, additional: [] }
    await send('crm', admin, person)
    return (await send('login', null, { school, login, password })).token
  }
  const teacher = await member(logins.teacher, 'Leela Menon', 'Education User')
  await member('demoteacher2', 'Farhan Qureshi', 'Education User')
  const student = await member(logins.student, 'Tanvi Rao', 'Student')
  const classmate = await member(logins.classmate, 'Rehan Gill', 'Student')
  await member(logins.parent, 'Suresh Rao', 'Parent')

  const room = { id: randomUUID(), year, grade, name: section, capacity: 40 }
  await send('erp/sections', admin, room)
  const enrol = async (name, guardian, roll) => {
    const id = randomUUID()
    const lead = { student: name, guardian, phone: '900000950' + roll, grade, source: 'Website' }
    const fields = { ...lead, followUp: null, note: '' }
    await send('enquiries', admin, { ...fields, id })
    await send('enquiries/' + id, admin, { ...fields, stage: 'Admitted', version: 1 }, 'PATCH')
    const { students } = await send('workspace', admin)
    const enrolment = students.find((s) => s.enquiryId === id)
    const place = { sectionId: room.id, roll, version: 0 }
    await send(`students/${enrolment.id}/placement`, admin, place)
    return enrolment.studentId
  }
  const link = (id, guardianId, login) =>
    send('erp/students/' + id, admin, {
      requestId: randomUUID(),
      action: 'portal',
      guardianId,
      login,
      current: null,
    })
  const tanvi = await enrol('Tanvi Rao', 'Suresh Rao', 1)
  const rehan = await enrol('Rehan Gill', 'Harpreet Gill', 2)
  await enrol('Esha Pillai', 'Mohan Pillai', 3)
  const { guardians } = await send('erp/students/' + tanvi, admin)
  // A changed relationship goes back to Pending, so it is verified in a second step.
  for (const step of [0, 1])
    await send('erp/students/' + tanvi, admin, {
      requestId: randomUUID(),
      action: 'relationship',
      guardianId: guardians[0].id,
      relationship: 'Father',
      linkVersion: guardians[0].linkVersion + step,
      status: 'Verified',
    })
  await link(tanvi, guardians[0].id, logins.parent)
  await link(tanvi, null, logins.student)
  await link(rehan, null, logins.classmate)

  const setup = await send('erp/school-day', admin)
  const subjects = []
  for (const name of ['Science', 'Mathematics', 'English']) {
    const old = setup.subjects.find((s) => s.name.toLowerCase() === name.toLowerCase() && s.active)
    const id = old?.id ?? randomUUID()
    if (!old) await send('erp/subjects', admin, { id, name, active: true, version: 0 })
    subjects.push(id)
  }
  const studio = {
    id: randomUUID(),
    name: 'Learning studio',
    capacity: 40,
    active: true,
    version: 0,
  }
  await send('erp/rooms', admin, studio)
  for (const weekday of setup.days)
    for (const { number: period } of setup.periods) {
      const at = (weekday + period) % 3
      const lesson = {
        subjectId: subjects[at],
        teacher: at === 2 ? 'demoteacher2' : logins.teacher,
        roomId: studio.id,
      }
      await send('erp/timetable/' + room.id, admin, { weekday, period, stamp: null, lesson })
    }

  const [science, maths] = subjects.map((subjectId) => ({ sectionId: room.id, subjectId }))
  const course = async (at, units) => {
    const ids = []
    for (const [title, lessons] of units) {
      const unitId = randomUUID()
      await send('learning/units', teacher, { id: unitId, ...at, title, version: 0 })
      for (const [title, body, published = true] of lessons) {
        const id = randomUUID()
        const lesson = { id, unitId, title, body, link: '', published, version: 0 }
        await send('learning/lessons', teacher, lesson)
        ids.push(id)
      }
    }
    return ids
  }
  const lessons = await course(science, [
    [
      'Light',
      [
        [
          'How light travels',
          'Light travels in straight lines. That is why you can see a torch beam in a dusty room, and why you cannot see around a corner.\n\nTry this: make a small hole in each of three cards and line them up in front of a torch. Move one card a little. What happens to the light?',
        ],
        [
          'Shadows',
          'A shadow forms where an object blocks light.\n\n1. Opaque objects give a dark shadow.\n2. Translucent objects give a faint shadow.\n3. Transparent objects give almost none.\n\nMove the object closer to the torch and the shadow grows.',
        ],
        ['Mirrors and reflection', 'A flat mirror sends light back at the same angle it arrived.'],
      ],
    ],
    ['Heat', [['Conduction', 'Draft notes for next week.', false]]],
  ])
  await course(maths, [
    [
      'Fractions',
      [
        [
          'Equivalent fractions',
          'Multiply the top and bottom by the same number: 1/2 = 2/4 = 3/6.',
        ],
        ['Adding fractions', 'Make the bottoms the same, then add the tops: 1/2 + 1/4 = 3/4.'],
      ],
    ],
  ])
  const { week } = await send(`learning/classes/${room.id}/${science.subjectId}`, teacher)
  const topics = ['How light travels', 'Shadows', 'Mirrors and reflection']
  for (const [i, lecture] of week.lectures.entries())
    await send('learning/lectures', teacher, {
      ...science,
      day: lecture.day,
      period: lecture.period,
      lessonId: lessons[i % 3],
      topic: topics[i % 3],
      note: i % 3 === 1 ? 'Bring a torch and a ruler.' : '',
      version: 0,
    })

  const work = async (at, kind, title, due, instructions, questions = []) => {
    const id = randomUUID()
    const body = { id, ...at, kind, title, instructions, due: shift(due), maximum: 10, questions }
    await send('learning/work', teacher, { ...body, published: true, version: 0 })
    return id
  }
  const drawing = await work(
    science,
    'Assignment',
    'Draw a shadow experiment',
    3,
    'Use a torch and any object at home. Draw what you see at three distances and write one sentence about each.',
  )
  const quiz = await work(science, 'Quiz', 'Light check', 1, 'Five minutes, no notes.', [
    {
      prompt: 'Light travels in',
      options: ['Curves', 'Straight lines', 'Circles'],
      answer: 1,
      marks: 2,
    },
    {
      prompt: 'Which object gives the darkest shadow?',
      options: ['Clear glass', 'Tracing paper', 'A book'],
      answer: 2,
      marks: 3,
    },
  ])
  await work(maths, 'Assignment', 'Fractions worksheet', 5, 'Questions 1 to 10 on page 42.')
  const answer = (token, id, work, fields) =>
    send(`learning/students/${id}/work/${work}`, token, {
      body: '',
      link: '',
      answers: [],
      version: 0,
      ...fields,
    })
  await answer(classmate, rehan, drawing, {
    body: 'Near the torch the shadow was as big as the wall. Further away it was smaller and sharper.',
  })
  await answer(classmate, rehan, quiz, { answers: [1, 0] })
  for (const lesson of lessons.slice(0, 1))
    await send(`learning/students/${tanvi}/lessons/${lesson}`, student, { done: true })
  return { added: true, school }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const api = 'http://127.0.0.1:' + (process.env.TC_API_PORT || 4010) + '/'
  const school = process.argv[2] ?? 'maple'
  const call = async (path, token, body, method = body ? 'POST' : 'GET') => {
    const res = await fetch(api + path, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: await res.json() }
  }
  const { added } = await addLearningDemo(call, school)
  console.log(
    added
      ? `Added Class ${grade} ${section} to ${school}. Choose "Sign in with a username" and use ${Object.values(logins).join(', ')}. The sample password is in tools/learning-demo.mjs.`
      : `Class ${grade} ${section} is already in ${school}.`,
  )
}
