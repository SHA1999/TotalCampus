// Fills a separate copy of CampusWeave with made-up schools for the load tests, and signs everyone in.
// It needs a running API with the built-in sign-in. See docs/load-tests.md.
//   node tests/load/data.mjs [--schools 10] [--students 1000] [--days 180]
// The sign-ins go to <TC_HOME>/load.json, which the k6 tests read. They are as good as passwords.
import { createHmac, randomBytes, randomUUID, scryptSync } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import pg from 'pg'
import { caller, password } from '../../tools/learning-demo.mjs'

const { values } = parseArgs({
  options: {
    schools: { type: 'string', default: '10' },
    students: { type: 'string', default: '1000' },
    days: { type: 'string', default: '180' },
  },
})
const [schools, students, days] = ['schools', 'students', 'days'].map((x) => Number(values[x]))
if (!process.env.TC_HOME || /demo$/.test(resolve(process.env.TC_HOME)))
  throw Error('Set TC_HOME to a folder that only the load tests use.')
if (process.env.TC_AUTH !== 'local' || process.env.TC_LIVE !== '0')
  throw Error('Set TC_AUTH=local and TC_LIVE=0, so that no message can leave this computer.')
if (!(schools > 0 && students >= 100 && students % 100 === 0 && students <= 4000 && days >= 0))
  throw Error('Give the students of a school in hundreds, from 100 to 4000.')

const home = resolve(process.env.TC_HOME)
const read = (name) => readFileSync(join(home, name), 'utf8').trim()
const call = caller('http://127.0.0.1:' + (process.env.TC_API_PORT || 4010))
async function send(path, token, body) {
  const { status, data } = await call(path, token, body)
  if (status >= 400) throw Error(`${path}: ${status} ${JSON.stringify(data)}`)
  return data
}
const pool = new pg.Pool({
  host: '127.0.0.1',
  port: Number(read('port')),
  database: 'postgres',
  user: 'tc_owner',
  password: read('owner.key'),
  max: 4,
})
const query = async (text, params) => (await pool.query(text, params)).rows

// What tools/school.mjs and the API make is made by them. The bulk goes in as SQL, in the same shape.
const salt = randomBytes(32).toString('hex')
const hash = salt + ':' + scryptSync(password, salt, 64).toString('hex')
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
const shift = (count) =>
  new Date(Date.parse(today + 'T00:00:00Z') + count * 86400000).toISOString().slice(0, 10)
const grades = 10
const letters = 'ABCDEFGHIJKLMNOP'
const perSection = 25
const routes = 10
const subjects = ['English', 'Hindi', 'Mathematics', 'Science', 'Social studies']
const first = [
  'Aarav',
  'Diya',
  'Ishaan',
  'Meera',
  'Kabir',
  'Anaya',
  'Vihaan',
  'Sara',
  'Rohan',
  'Zoya',
]
const last = ['Sharma', 'Patel', 'Verma', 'Nair', 'Singh', 'Gupta', 'Rao', 'Khan', 'Mehta', 'Ali']
const number = (n, size) => String(n).padStart(size, '0')

const key = readFileSync(join(home, 'session.key'))
// The same token as a sign-in gives. See ticket() in apps/api/src/session.ts.
async function signIn(school, logins, app) {
  const rows = await query(
    `INSERT INTO campus.sessions(school_id,login,method,client,expires)
     SELECT $1,l,$3,'Load test',now()+interval '10 days' FROM unnest($2::text[]) l
     RETURNING login,id,(extract(epoch FROM expires)*1000)::bigint AS expires,
      (SELECT revision FROM campus.memberships m WHERE m.school_id=$1 AND m.user_id=login) AS revision`,
    [school, logins, app ? 'Phone app' : 'Password'],
  )
  return new Map(
    rows.map((s) => {
      const data = [school, s.login, s.revision, s.expires, app ? 'demo-app' : 'demo', s.id].join(
        '.',
      )
      return [s.login, data + '.' + createHmac('sha256', key).update(data).digest('hex')]
    }),
  )
}

async function addSchool(n) {
  const school = 'load' + number(n, 2)
  if ((await query('SELECT 1 FROM campus.schools WHERE id=$1', [school])).length)
    throw Error(school + ' is already there. Start with a new TC_HOME.')
  const add = ['add', '--id', school, '--name', `Load Test School ${n}`, '--admin', 'Asha Menon']
  execFileSync(process.execPath, ['tools/school.mjs', ...add, '--local'], { stdio: 'pipe' })
  const admin = (await send('demo', null, { school })).token
  const people = (role, prefix, count) =>
    query(
      `INSERT INTO campus.memberships(school_id,user_id,display_name,access_role,profiles,password_hash)
       SELECT $1,$2||lpad(i::text,4,'0'),$3||' '||i,'Viewer',ARRAY[$3],$5 FROM generate_series(1,$4::int) i`,
      [school, prefix, role, count, hash],
    )
  const perGrade = students / grades / perSection
  const rooms = []
  for (let grade = 1; grade <= grades; grade++)
    for (let i = 0; i < perGrade; i++)
      rooms.push({ id: randomUUID(), year, grade, name: letters[i], capacity: 40 })
  await people('Education User', 'teacher', rooms.length)
  await people('Accounts User', 'accounts', 3)
  await people('Counsellor', 'counsellor', 5)
  await people('Driver', 'driver', routes)
  await people('Parent', 'parent', students)
  await people('Student', 'student', students)

  for (const room of rooms) await send('erp/sections', admin, room)
  const taught = subjects.map((name) => ({ id: randomUUID(), name }))
  for (const x of taught) await send('erp/subjects', admin, { ...x, active: true, version: 0 })

  // Students come in the way an office brings them in.
  const rows = Array.from({ length: students }, (_, i) => {
    const at = i % rooms.length
    const family = last[Math.floor(i / 10) % 10]
    return {
      student: `${first[i % 10]} ${family} ${i + 1}`,
      birthDate: `${year - rooms[at].grade - 5}-06-15`,
      grade: 'Class ' + rooms[at].grade,
      guardian: `${first[(i + 3) % 10]} ${family} ${i + 1}`,
      relationship: 'Father',
      phone: '9' + number(n, 3) + number(i + 1, 6),
      email: `parent${i + 1}@${school}.example`,
      section: rooms[at].name,
      roll: String(Math.floor(i / rooms.length) + 1),
    }
  })
  for (let i = 0; i < rows.length; i += 250) {
    const part = { kind: 'students', rows: rows.slice(i, i + 250), commit: true }
    const { errors } = await send('imports', admin, { ...part, requestId: randomUUID() })
    if (errors.length) throw Error(JSON.stringify(errors[0]))
  }

  // Number i of the import signs in as parent i and student i.
  await query(
    'CREATE TABLE IF NOT EXISTS public.load_people(school text,n int,student uuid,guardian uuid)',
  )
  await query(
    `INSERT INTO public.load_people SELECT s.school_id,substring(s.name FROM '\\d+$')::int,s.id,g.guardian_id
     FROM campus.students s JOIN campus.student_guardians g ON (g.school_id,g.student_id)=(s.school_id,s.id)
     WHERE s.school_id=$1`,
    [school],
  )
  await query("UPDATE campus.student_guardians SET status='Verified' WHERE school_id=$1", [school])
  await query(
    `INSERT INTO campus.portal_logins(school_id,login,guardian_id,actor)
     SELECT school,'parent'||lpad(n::text,4,'0'),guardian,'staff-'||school FROM public.load_people WHERE school=$1`,
    [school],
  )
  await query(
    `INSERT INTO campus.portal_logins(school_id,login,student_id,actor)
     SELECT school,'student'||lpad(n::text,4,'0'),student,'staff-'||school FROM public.load_people WHERE school=$1`,
    [school],
  )

  // One teacher for each section, for every lesson of the week.
  await query(
    `INSERT INTO campus.timetable_lessons(school_id,section_id,year,weekday,period,subject_id,teacher,stamp)
     SELECT s.school_id,s.id,s.year,d,p.number,($2::uuid[])[1+(d+p.number)%${subjects.length}],
      'teacher'||lpad((row_number() OVER (PARTITION BY d,p.number ORDER BY s.grade,s.name))::text,4,'0'),gen_random_uuid()
     FROM campus.sections s JOIN campus.school_weeks w ON w.school_id=s.school_id CROSS JOIN LATERAL unnest(w.days) d
     JOIN campus.periods p ON p.school_id=s.school_id WHERE s.school_id=$1`,
    [school, taught.map((x) => x.id)],
  )

  // Only the class teacher marks the register.
  for (const [i, room] of rooms.entries()) {
    const teacher = 'teacher' + number(i + 1, 4)
    await send(`erp/sections/${room.id}/teacher`, admin, { teacher, version: 0 })
  }

  // Buses in Hyderabad. Half of the students ride.
  const centre = { lat: 17.4319, lng: 78.4073 }
  await send('erp/transport/school', admin, { ...centre, version: 0 })
  const buses = []
  for (let r = 1; r <= routes; r++) {
    const id = randomUUID()
    const stops = Array.from({ length: 8 }, (_, i) => ({
      name: 'Stop ' + (i + 1),
      pickup: `07:${number(i * 5, 2)}`,
      drop: `16:${number(40 - i * 5, 2)}`,
      place: { lat: centre.lat - 0.005 * (8 - i), lng: centre.lng - 0.004 * r },
    }))
    await send('erp/services', admin, {
      ...{ id, kind: 'Transport', name: 'Route ' + r, place: 'TS 09 AB ' + (1000 + r) },
      ...{ contact: 'Driver ' + r, phone: '9000000000', capacity: 400, fee: 0 },
      ...{ driver: 'driver' + number(r, 4), stops, active: true, version: 0 },
    })
    buses.push({ id, stops })
  }
  await query(
    `INSERT INTO campus.service_members(school_id,id,group_id,kind,student_id,stop,starts,actor,version)
     SELECT school,gen_random_uuid(),($2::uuid[])[1+n%${routes}],'Transport',student,'Stop '||1+(n/${routes})%8,
      $3::date,'staff-'||school,1 FROM public.load_people WHERE school=$1 AND n<=$4::int`,
    [school, buses.map((x) => x.id), shift(-30), students / 2],
  )

  // The books: a plan for each class and two terms of bills.
  for (let grade = 1; grade <= grades; grade++) {
    const plan = randomUUID()
    const items = [{ name: 'Tuition', account: '4000', amount: 1500000 }]
    await send('erp/fee-plans', admin, { id: plan, year, grade, name: `Class ${grade} fee`, items })
    for (const [label, due] of [
      ['Term 1', -90],
      ['Term 2', 10],
    ])
      await send(`erp/fee-plans/${plan}/issue`, admin, {
        ...{ requestId: randomUUID(), label, posted: today, due: due < 0 ? today : shift(due) },
      })
  }

  // Leads of the last year.
  await query(
    `INSERT INTO campus.enquiries(school_id,id,student,guardian,phone,grade,source,stage,created,updated)
     SELECT $1,gen_random_uuid(),'Lead '||i,'Parent of lead '||i,'8'||lpad(i::text,9,'0'),1+i%10,
      (ARRAY['Website','Referral','Walk-in','Phone'])[1+i%4],(ARRAY['New','Contacted','Visit scheduled'])[1+i%3],
      now()-i*interval '6 hours',now()-i*interval '6 hours' FROM generate_series(1,$2::int) i`,
    [school, students],
  )

  // A year so far of attendance. Its alerts were sent long ago, so its triggers rest.
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query("SET LOCAL session_replication_role='replica'")
    await client.query(
      `CREATE TEMP TABLE past ON COMMIT DROP AS SELECT d::date AS day FROM
       generate_series($1::date-$2::int*7/6,$1::date-1,'1 day') d WHERE extract(isodow FROM d)<7`,
      [today, days],
    )
    await client.query(
      `INSERT INTO campus.attendance_registers(school_id,section_id,day,version,actor)
       SELECT s.school_id,s.id,p.day,1,'staff-'||s.school_id FROM campus.sections s,past p WHERE s.school_id=$1`,
      [school],
    )
    await client.query(
      `INSERT INTO campus.attendance_marks(school_id,enrolment_id,day,section_id,status)
       SELECT l.school_id,l.enrolment_id,p.day,l.section_id,CASE WHEN random()<0.05 THEN 'Absent' ELSE 'Present' END
       FROM campus.placements l,past p WHERE l.school_id=$1`,
      [school],
    )
    await client.query('COMMIT')
  } finally {
    client.release()
  }

  // Everyone is signed in once. Parents, students and drivers use the phone app.
  const logins = (prefix, count) =>
    Array.from({ length: count }, (_, i) => prefix + number(i + 1, 4))
  const staff = await signIn(school, [
    ...logins('teacher', rooms.length),
    ...logins('accounts', 3),
    ...logins('counsellor', 5),
  ])
  const phones = await signIn(
    school,
    [...logins('parent', students), ...logins('student', students), ...logins('driver', routes)],
    true,
  )

  // A lesson with notes, a video and a quiz for each section.
  const video = { id: randomUUID(), bytes: 12 * 1024 * 1024 }
  const bytes = Buffer.alloc(4 * 1024 * 1024, 7)
  bytes.write('\x00\x00\x00\x18ftypmp42', 0, 'latin1')
  const maths = taught[2].id
  const questions = Array.from({ length: 10 }, (_, i) => ({
    ...{ prompt: `What is ${i} + ${i}?`, options: [i, 2 * i, 3 * i + 1].map(String) },
    ...{ answer: 1, marks: 1 },
  }))
  for (const question of questions) question.options = [...new Set([...question.options, '99'])]
  const quizzes = []
  for (const [i, room] of rooms.entries()) {
    const teacher = staff.get('teacher' + number(i + 1, 4))
    const about = { sectionId: room.id, subjectId: maths }
    if (!i) {
      await send('learning/files', teacher, { ...video, name: 'Numbers.mp4' })
      for (let part = 0; part < 3; part++)
        await send(`learning/files/${video.id}/parts/${part}`, teacher, bytes)
    }
    const unitId = randomUUID()
    await send('learning/units', teacher, { id: unitId, ...about, title: 'Numbers', version: 0 })
    for (const title of ['Adding', 'Taking away', 'Multiplying'])
      await send('learning/lessons', teacher, {
        ...{ id: randomUUID(), unitId, title, body: 'Read this first. '.repeat(100), link: '' },
        ...{ files: !i && title === 'Adding' ? [video.id] : [], published: true, version: 0 },
      })
    const quiz = randomUUID()
    await send('learning/work', teacher, {
      ...{ id: quiz, ...about, kind: 'Quiz', title: 'Numbers quiz', instructions: '' },
      ...{ due: shift(7), maximum: 10, questions, minutes: null, published: true, version: 0 },
    })
    quizzes.push(quiz)
  }
  for (const title of ['Sports day', 'Library week', 'New canteen menu'])
    await send('erp/notices', admin, {
      ...{ id: randomUUID(), title, body: 'Please read this notice.', audience: 'Everyone' },
      ...{ grade: null, starts: today, ends: shift(20), active: true, version: 0 },
    })
  await send('admission-settings', admin, {
    ...{
      open: true,
      year: year + 1,
      grades: [1, 2, 3, 4, 5],
      fee: 0,
      instructions: '',
      version: 0,
    },
  }).catch((err) => console.warn(school, err.message))

  const found = await query(
    'SELECT n,student,guardian FROM public.load_people WHERE school=$1 ORDER BY n',
    [school],
  )
  return {
    ...{ id: school, admin, video: video.id, maths },
    teachers: rooms.map((room, i) => ({
      token: staff.get('teacher' + number(i + 1, 4)),
      section: room.id,
    })),
    accounts: logins('accounts', 3).map((x) => staff.get(x)),
    counsellors: logins('counsellor', 5).map((x) => staff.get(x)),
    parents: found.map(({ n, student }) => ({
      ...{ token: phones.get('parent' + number(n, 4)), student, rides: n <= students / 2 },
    })),
    students: found.map(({ n, student }) => ({
      ...{ token: phones.get('student' + number(n, 4)), student },
      ...{ quiz: quizzes[(n - 1) % rooms.length] },
    })),
    drivers: buses.map(({ id, stops }, i) => ({
      ...{ token: phones.get('driver' + number(i + 1, 4)), route: id },
      path: stops.map((x) => x.place).concat(centre),
    })),
  }
}

if (existsSync(join(home, 'load.json'))) throw Error('This TC_HOME already has load test schools.')
const began = Date.now()
const made = []
for (let n = 1; n <= schools; n += 3)
  made.push(
    ...(await Promise.all([n, n + 1, n + 2].filter((x) => x <= schools).map((x) => addSchool(x)))),
  )
await pool.query('ANALYZE')
await pool.end()
// The last day with school, for the attendance test.
const workday = new Date(today + 'T00:00:00Z').getUTCDay() ? today : shift(-1)
writeFileSync(join(home, 'load.json'), JSON.stringify({ today, workday, schools: made }), {
  mode: 0o600,
})
console.log(
  `Added ${schools} schools with ${students} students each in ${Math.round((Date.now() - began) / 1000)} s.`,
)
