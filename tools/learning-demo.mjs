// Adds one fictional class with lessons and classwork to the running local demo.
// Usage: pnpm demo:learning [maple|cedar]
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { crc32 } from 'node:zlib'

// Sample sign-ins for the loopback demo only.
export const password = 'samplepassphrase123'
export const logins = {
  teacher: 'demoteacher',
  student: 'demostudent',
  classmate: 'democlassmate',
  parent: 'demoparent',
  driver: 'demodriver',
  // The mother of two children in different classes.
  mother: 'demomother',
  // Teaches science to both of them.
  teacher2: 'demoteacher2',
}
const section = 'LMS'
const grade = 7
const dates = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })

// A one-page worksheet, written by hand so that the demo needs no binary file.
const worksheet = () =>
  pdfOf([['Shadows worksheet', '1. Name an opaque object.', '2. When is your shadow longest?']])
// Each page is a heading and its lines.
export function pdfOf(pages) {
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Kids[${kids}]/Count ${pages.length}>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    ...pages.flatMap((lines, page) => {
      const text = lines.map(
        (x, i) => `BT /F1 ${i ? 14 : 22} Tf 60 ${760 - i * 40} Td (${x}) Tj ET`,
      )
      const stream = text.join('\n')
      return [
        `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${5 + page * 2} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`,
        `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`,
      ]
    }),
  ]
  let pdf = '%PDF-1.4\n'
  const places = objects.map((x, i) => {
    const at = pdf.length
    pdf += `${i + 1} 0 obj\n${x}\nendobj\n`
    return String(at).padStart(10, '0') + ' 00000 n \n'
  })
  const size = objects.length + 1
  const table = `xref\n0 ${size}\n0000000000 65535 f \n${places.join('')}`
  return Buffer.from(
    `${pdf}${table}trailer\n<</Size ${size}/Root 1 0 R>>\nstartxref\n${pdf.length}\n%%EOF\n`,
  )
}

// A small EPUB book. Its zip file keeps every page as it is, without compression.
export function epubOf(title, creator, chapters, extra = {}) {
  const page = (name, body) =>
    `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${name}</title></head><body>${body}</body></html>`
  const files = {
    mimetype: 'application/epub+zip',
    'META-INF/container.xml':
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'book/book.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:creator>${creator}</dc:creator></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${chapters
      .map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`)
      .join(
        '',
      )}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`,
    'book/nav.xhtml': page(
      'Contents',
      `<nav epub:type="toc"><ol>${chapters.map(([name], i) => `<li><a href="c${i}.xhtml#start">${name}</a></li>`).join('')}</ol></nav>`,
    ),
    ...Object.fromEntries(
      chapters.map(([name, body], i) => [
        `book/c${i}.xhtml`,
        page(name, `<h1 id="start">${name}</h1>${body}`),
      ]),
    ),
    ...extra,
  }
  const entries = []
  const index = []
  let at = 0
  for (const [path, contents] of Object.entries(files)) {
    const name = Buffer.from(path)
    const bytes = Buffer.from(contents)
    // Version, flags, method, time and date, checksum, two sizes, then the length of the name.
    const about = Buffer.alloc(26)
    about.writeUInt16LE(20, 0)
    about.writeUInt16LE(0x21, 8)
    about.writeUInt32LE(crc32(bytes), 10)
    about.writeUInt32LE(bytes.length, 14)
    about.writeUInt32LE(bytes.length, 18)
    about.writeUInt16LE(name.length, 22)
    entries.push(Buffer.from('PK\x03\x04'), about, name, bytes)
    const place = Buffer.alloc(14)
    place.writeUInt32LE(at, 10)
    index.push(Buffer.from('PK\x01\x02\x14\x00'), about, place, name)
    at += 30 + name.length + bytes.length
  }
  const list = Buffer.concat(index)
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06', 'latin1')
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(list.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...entries, list, end])
}

// `call` sends one API request and returns { status, data }. Plain bytes go as they are.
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
  await addEvents()
  const { sections } = await send('workspace', admin)
  if (sections.some((s) => s.name === section && s.grade === grade && s.year === year)) {
    await addBus()
    return { added: false, school }
  }

  async function member(login, name, role) {
    const person = { action: 'staff', login, name, active: true, password, role, additional: [] }
    await send('crm', admin, person)
    return (await send('login', null, { school, login, password })).token
  }

  // A bus route in Hyderabad with a driver, for the live map in the phone app. Tanvi rides it.
  async function addBus() {
    const name = 'Lake route'
    const { groups } = await send('erp/services/Transport', admin)
    if (groups.some((x) => x.name === name)) return
    const setup = await send('erp/transport', admin)
    if (!setup.schools[0].place)
      await send('erp/transport/school', admin, { lat: 17.4319, lng: 78.4073, version: 0 })
    if (!setup.drivers.some((x) => x.login === logins.driver))
      await member(logins.driver, 'Raju Nayak', 'Driver')
    const stop = (name, pickup, drop, lat, lng) => ({ name, pickup, drop, place: { lat, lng } })
    const id = randomUUID()
    await send('erp/services', admin, {
      id,
      kind: 'Transport',
      name,
      place: 'TS 09 AB 4321',
      contact: 'Raju Nayak',
      phone: '9000009504',
      capacity: 30,
      fee: 0,
      driver: logins.driver,
      stops: [
        stop('Khajaguda Lake', '07:20', '16:20', 17.4179, 78.3702),
        stop('Darga Road', '07:30', '16:10', 17.4149, 78.3853),
        stop('Film Nagar', '07:40', '16:00', 17.4151, 78.4038),
      ],
      active: true,
      version: 0,
    })
    const { rows } = await send('students?q=Tanvi%20Rao', admin)
    const ride = {
      id: randomUUID(),
      studentId: rows[0].studentId,
      stop: 'Darga Road',
      starts: today,
    }
    await send(`erp/services/${id}/places`, admin, ride)
  }

  // Events for the banners in the phone app. They are added again once the old ones are over.
  async function addEvents() {
    const { notices } = await send('erp/notices', admin)
    if (notices.some((x) => x.kind === 'Event' && x.grade === grade && x.eventOn >= today)) return
    for (const [days, title, body] of [
      [
        1,
        'Inter-house sports day',
        'Races, relays and tug of war on the main ground. Wear your house colour and bring a water bottle. Families are welcome from 9 am.',
      ],
      [
        6,
        'Science exhibition',
        'Every class shows a working model in the hall. Doors open for families at 10 am.',
      ],
      [
        12,
        'Annual day celebration',
        'An evening of music, dance and drama by the students. Gates open at 4:30 pm.',
      ],
    ])
      await send('erp/notices', admin, {
        id: randomUUID(),
        title,
        body,
        audience: 'Families',
        grade,
        starts: today,
        ends: shift(days),
        active: true,
        kind: 'Event',
        pinned: false,
        eventOn: shift(days),
        version: 0,
      })
  }

  const teacher = await member(logins.teacher, 'Leela Menon', 'Education User')
  await member('demoteacher2', 'Farhan Qureshi', 'Education User')
  const student = await member(logins.student, 'Tanvi Rao', 'Student')
  const classmate = await member(logins.classmate, 'Rehan Gill', 'Student')
  await member(logins.parent, 'Suresh Rao', 'Parent')

  const room = { id: randomUUID(), year, grade, name: section, capacity: 40 }
  await send('erp/sections', admin, room)
  const enrol = async (name, guardian, roll) => {
    // Demo students arrive as an import of existing students; new families come through an
    // admission case instead.
    const row = {
      student: name,
      birthDate: `${year - grade - 5}-06-15`,
      grade: 'Class ' + grade,
      guardian,
      relationship: 'Parent',
      phone: '900000950' + roll,
      email: '',
    }
    await send('imports', admin, {
      kind: 'students',
      rows: [row],
      commit: true,
      requestId: randomUUID(),
    })
    const students = await send('students?q=' + encodeURIComponent(name), admin)
    const enrolment = students.rows.find((s) => s.student === name)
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
  await addBus()
  // A term's fee, so that the family has a bill to pay.
  const plan = randomUUID()
  await send('erp/fee-plans', admin, {
    id: plan,
    year,
    grade,
    name: `Class ${grade} term fee`,
    items: [{ name: 'Tuition', account: '4000', amount: 2500 }],
  })
  await send(`erp/fee-plans/${plan}/issue`, admin, {
    requestId: randomUUID(),
    label: 'Term 1',
    posted: today,
    due: today,
  })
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
      for (const [title, body, published = true, files = []] of lessons) {
        const id = randomUUID()
        const lesson = { id, unitId, title, body, link: '', files, published, version: 0 }
        await send('learning/lessons', teacher, lesson)
        ids.push(id)
      }
    }
    return ids
  }
  const file = randomUUID()
  const pdf = worksheet()
  const name = 'Shadows worksheet.pdf'
  await send('learning/files', teacher, { id: file, name, bytes: pdf.length })
  await send(`learning/files/${file}/parts/0`, teacher, pdf)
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
          true,
          [file],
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

  // A made-up address. Paste a real meeting link in "Online class" to try it.
  const meeting = 'https://meet.example.com/class-7-science'
  await send('learning/rooms', teacher, { ...science, meeting, discussion: true, version: 0 })

  const work = async (at, kind, title, due, instructions, questions = [], minutes = null, more) => {
    const id = randomUUID()
    const body = { id, ...at, kind, title, instructions, due: shift(due), maximum: 10, questions }
    await send('learning/work', teacher, {
      ...body,
      minutes,
      published: true,
      version: 0,
      ...more,
    })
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
  // The quiz at the end of a lesson. Handing it in finishes the lesson and shows the answers.
  const mirrors = [
    {
      prompt: 'Light hits a flat mirror at 30°. At what angle does it leave?',
      options: ['15°', '30°', '60°', '90°'],
      answer: 1,
      marks: 1,
      why: 'A flat mirror sends light back at the same angle it arrived.',
    },
    {
      prompt: 'Why can you see your face in a mirror but not in a wall?',
      options: [
        'A mirror is smooth',
        'A mirror is cold',
        'A wall is taller',
        'A wall has no light',
      ],
      answer: 0,
      marks: 1,
      why: 'A smooth surface sends the light back in order. A rough wall scatters it in every direction.',
    },
    {
      prompt: 'What does light do when it meets a mirror?',
      options: ['It stops', 'It bends around it', 'It bounces back', 'It passes through'],
      answer: 2,
      marks: 1,
      why: 'Bouncing back is called reflection.',
    },
  ]
  const check = await work(science, 'Quiz', 'Mirrors check', 6, '', mirrors, null, {
    lessonId: lessons[2],
    reveal: true,
  })
  await answer(classmate, rehan, check, { answers: [2, 0, 2] })
  for (const lesson of lessons.slice(0, 1))
    await send(`learning/students/${tanvi}/lessons/${lesson}`, student, { done: true })

  const sums = [
    { prompt: 'What is 1/2 + 1/4?', options: ['2/6', '3/4', '1/6'], answer: 1, marks: 2 },
    { prompt: 'Which equals 1/2?', options: ['3/6', '2/5', '4/6'], answer: 0, marks: 2 },
  ]
  await work(maths, 'Quiz', 'Fractions in ten minutes', 4, '', sums, 10)
  for (const question of sums) {
    const entry = { id: randomUUID(), ...maths, topic: 'Fractions', question, version: 0 }
    await send('learning/questions', teacher, entry)
  }
  const question = { id: randomUUID(), parentId: null, body: 'Why is my shadow longer at 5 pm?' }
  await send(`learning/students/${rehan}/subjects/${science.subjectId}/posts`, classmate, question)
  await send('learning/posts', teacher, {
    ...science,
    id: randomUUID(),
    parentId: null,
    announcement: true,
    body: 'Please bring a torch, a ruler and some thick card for the next lecture.',
  })

  const skills = {
    id: randomUUID(),
    title: 'Study skills',
    summary: 'Plan your week, take useful notes and revise without stress.',
    firstGrade: 6,
    lastGrade: 12,
    published: false,
    pass: 60,
    version: 0,
    questions: [
      {
        prompt: 'When should you read your notes again?',
        options: ['Within a day', 'Only before the exam'],
        answer: 0,
        marks: 1,
      },
      {
        prompt: 'A good study plan has',
        options: ['Six hours without a stop', 'Short sessions with breaks'],
        answer: 1,
        marks: 1,
      },
    ],
  }
  await send('learning/courses', teacher, skills)
  await course({ courseId: skills.id }, [
    [
      'Getting organised',
      [
        ['Plan your week', 'Write down every fixed hour first. Then give each subject two slots.'],
        ['Take useful notes', 'Write the idea in your own words, then one example.'],
      ],
    ],
  ])
  await send('learning/courses', teacher, { ...skills, published: true, version: 1 })

  // A mandatory course with a video, slides and a page. Each one has a question to answer.
  const ask = (prompt, options, answer, why, at = null) => {
    return { id: randomUUID(), kind: 'Question', prompt, options, answer, why, at }
  }
  const slide = (title, body = '', look = 'Plain') => {
    return { id: randomUUID(), kind: 'Slide', title, body, fileId: null, look }
  }
  const safety = {
    ...skills,
    id: randomUUID(),
    title: 'Stay safe online',
    summary: 'Spot a trick message, keep your accounts safe and know who to tell.',
    firstGrade: 7,
    lastGrade: 8,
    questions: [],
    required: true,
    due: dates.format(Date.now() + 7 * 86400000),
    inOrder: true,
    category: 'Safety',
    outcomes: [
      'Spot the three signs of a trick message',
      'Make a password that is long and easy to remember',
      'Know who to tell when something feels wrong',
    ],
  }
  await send('learning/courses', teacher, safety)
  const film = randomUUID()
  const bytes = readFileSync(new URL('samples/unsafe-message.webm', import.meta.url))
  await send('learning/files', teacher, {
    id: film,
    name: 'Unsafe message.webm',
    bytes: bytes.length,
  })
  await send(`learning/files/${film}/parts/0`, teacher, bytes)
  const parts = [
    [
      'Messages',
      [
        {
          title: 'Is this message safe?',
          kind: 'Video',
          minutes: 1,
          mediaId: film,
          files: [film],
          steps: [
            ask(
              'What should you do with this message?',
              ['Reply quickly', 'Leave it and tell an adult', 'Send it to a friend'],
              1,
              'A real prize never needs your password.',
              9,
            ),
          ],
        },
      ],
    ],
    [
      'Passwords',
      [
        {
          title: 'Strong passwords',
          kind: 'Slides',
          minutes: 3,
          steps: [
            slide('A strong password in three steps', '', 'Green'),
            slide(
              'Length beats symbols',
              '- Pick three words that do not belong together\n- Add a number you will remember\n- Never use your name or birthday',
            ),
            ask(
              'Which password is the strongest?',
              ['tanvi2014', 'river-lamp-biscuit-42', 'P@ss1'],
              1,
              'It is long, and nobody can guess it from what they know about you.',
            ),
            slide(
              'One account, one password',
              'If one site leaks it, the others stay safe.',
              'Gold',
            ),
          ],
        },
        {
          title: 'Who to tell',
          body: 'Tell someone the same day when a message scares you or asks for a secret.\n\n- A parent or guardian\n- Your class teacher\n- The school office',
          minutes: 2,
          steps: [
            ask(
              'A stranger asks you to keep a chat secret. What do you do?',
              ['Keep the secret', 'Tell an adult you trust'],
              1,
              'A safe person never asks a child to keep a chat secret.',
            ),
          ],
        },
      ],
    ],
  ]
  for (const [title, lessons] of parts) {
    const unitId = randomUUID()
    await send('learning/units', teacher, { id: unitId, courseId: safety.id, title, version: 0 })
    for (const lesson of lessons)
      await send('learning/lessons', teacher, {
        id: randomUUID(),
        unitId,
        body: '',
        link: '',
        files: [],
        published: true,
        version: 0,
        ...lesson,
      })
  }
  await send('learning/courses', teacher, { ...safety, published: true, version: 1 })

  const shelve = async (fields, file, bytes) => {
    const fileId = file ? randomUUID() : null
    if (file) {
      await send('learning/files', teacher, { id: fileId, name: file, bytes: bytes.length })
      await send(`learning/files/${fileId}/parts/0`, teacher, bytes)
    }
    await send('library', teacher, {
      id: randomUUID(),
      creator: '',
      summary: '',
      subjectId: science.subjectId,
      firstGrade: 6,
      lastGrade: 8,
      fileId,
      link: '',
      body: '',
      coverId: null,
      published: true,
      version: 0,
      ...fields,
    })
  }
  const story = [
    [
      'The dark hall',
      '<p>The lights went out just as Meera reached the stage.</p><p>She held up her torch. On the wall behind her stood a giant with her own two plaits.</p><p>“Move closer,” said Kabir. She did, and the giant grew.</p>',
    ],
    [
      'The longest shadow',
      '<p>At five in the evening the whole team lined up on the field.</p><p>Every shadow reached the far goal. “The sun is low,” said Meera, “so the light comes from the side.”</p>',
    ],
    [
      'Three circles',
      '<p>For the school fair they hung three lamps: red, green and blue.</p><p>Where all three met, the wall was white.</p>',
    ],
  ]
  await shelve(
    {
      kind: 'Book',
      title: 'The Shadow Team',
      creator: 'Leela Menon',
      summary: 'A short story about light, in three chapters.',
    },
    'The Shadow Team.epub',
    epubOf('The Shadow Team', 'Leela Menon', story),
  )
  await shelve(
    { kind: 'Document', title: 'Light: notes to revise', creator: 'Leela Menon' },
    'Light notes.pdf',
    pdfOf([
      ['Light', 'Light travels in straight lines.', 'It is the fastest thing we know.'],
      ['Shadows', 'An object that blocks light makes a shadow.', 'A closer lamp makes it larger.'],
      ['Mirrors', 'Light leaves a flat mirror at the angle it arrived.'],
    ]),
  )
  await shelve({
    kind: 'Article',
    title: 'How to read a science chapter',
    subjectId: null,
    firstGrade: 1,
    lastGrade: 12,
    body: 'Look at the pictures and headings first. Then read one section at a time.\n\nAfter each section\n\n- Close the book and say the main idea aloud.\n- Write one question that you still have.\n- Draw what you read.',
  })
  return { added: true, school }
}

// A mother with two children in different classes, who share a bus. It needs the class above.
export async function addFamilyDemo(call, school = 'maple') {
  const send = async (path, token, body) => {
    const { status, data } = await call(path, token, body)
    if (status >= 400) throw Error(`${path}: ${data.message}`)
    return data
  }
  const admin = (await send('demo', null, { school })).token
  if ((await send('students?q=Rohan%20Iyer', admin)).rows.length) return { added: false }
  const today = dates.format(new Date())
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
  const person = { action: 'staff', login: logins.mother, name: 'Lakshmi Iyer', active: true }
  await send('crm', admin, { ...person, password, role: 'Parent', additional: [] })
  const login = logins.teacher2
  const teacher = (await send('login', null, { school, login, password })).token
  const { subjects, days, periods } = await send('erp/school-day', admin)
  const science = subjects.find((x) => x.name === 'Science').id
  const { groups } = await send('erp/services/Transport', admin)
  const bus = groups.find((x) => x.name === 'Lake route')
  let mother
  for (const [name, grade, at, title, amount] of [
    ['Isha Iyer', 8, 0, 'Label the parts of a cell', 300000],
    ['Rohan Iyer', 5, 1, 'Draw your favourite leaf', 220000],
  ]) {
    const room = { id: randomUUID(), year, grade, name: section, capacity: 40 }
    await send('erp/sections', admin, room)
    const row = {
      student: name,
      birthDate: `${year - grade - 5}-08-20`,
      grade: 'Class ' + grade,
      guardian: 'Lakshmi Iyer',
      relationship: 'Mother',
      phone: '900000960' + at,
      email: '',
    }
    const rows = { kind: 'students', rows: [row], commit: true, requestId: randomUUID() }
    await send('imports', admin, rows)
    const [{ id, studentId }] = (await send('students?q=' + encodeURIComponent(name), admin)).rows
    await send(`students/${id}/placement`, admin, { sectionId: room.id, roll: 1, version: 0 })
    const change = (body) =>
      send('erp/students/' + studentId, admin, { requestId: randomUUID(), ...body })
    const known = async () => (await send('erp/students/' + studentId, admin)).guardians
    // Both children are linked to one parent record. That is what makes them a family.
    if (!mother) mother = (await known())[0].id
    else {
      for (const other of await known())
        await change({
          action: 'relationship',
          guardianId: other.id,
          relationship: 'Aunt',
          linkVersion: other.linkVersion,
          status: 'Revoked',
        })
      await change({ action: 'link', guardianId: mother, relationship: 'Parent' })
    }
    for (let i = 0; i < 2; i++) {
      const { linkVersion } = (await known()).find((x) => x.id === mother)
      const link = { guardianId: mother, relationship: 'Mother', linkVersion, status: 'Verified' }
      await change({ action: 'relationship', ...link })
    }
    if (!at)
      await change({ action: 'portal', guardianId: mother, login: logins.mother, current: null })
    // The second demo teacher is free in the periods of the first one.
    const weekday = [...days].sort()[0]
    const { number: period } = periods.filter((x) => (weekday + x.number) % 3 !== 2)[at]
    const lesson = { subjectId: science, teacher: login, roomId: null }
    await send('erp/timetable/' + room.id, admin, { weekday, period, stamp: null, lesson })
    const due = new Date(Date.parse(today + 'T00:00:00Z') + (2 + at) * 86400000)
    await send('learning/work', teacher, {
      id: randomUUID(),
      sectionId: room.id,
      subjectId: science,
      kind: 'Assignment',
      // The older child takes it to school. For the younger one a parent can hand it in.
      handIn: at ? 'App' : 'School',
      title,
      instructions: 'Use a pencil and write the names neatly.',
      due: due.toISOString().slice(0, 10),
      maximum: 10,
      minutes: null,
      questions: [],
      published: true,
      version: 0,
    })
    const plan = randomUUID()
    const items = [{ name: 'Tuition', account: '4000', amount }]
    const fee = { id: plan, year, grade, name: `Class ${grade} term fee`, items }
    await send('erp/fee-plans', admin, fee)
    const issue = { requestId: randomUUID(), label: 'Term 1', posted: today, due: today }
    await send(`erp/fee-plans/${plan}/issue`, admin, issue)
    const ride = { id: randomUUID(), studentId, stop: 'Darga Road', starts: today }
    if (bus) await send(`erp/services/${bus.id}/places`, admin, ride)
  }
  return { added: true }
}

// Sends one request to the API at this address.
export const caller =
  (api) =>
  async (path, token, body, method = body ? 'POST' : 'GET') => {
    const bytes = Buffer.isBuffer(body)
    const res = await fetch(api + '/' + path, {
      method,
      headers: {
        ...(body
          ? { 'Content-Type': bytes ? 'application/octet-stream' : 'application/json' }
          : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: !body || bytes ? body : JSON.stringify(body),
    })
    return { status: res.status, data: await res.json() }
  }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const api = 'http://127.0.0.1:' + (process.env.TC_API_PORT || 4010)
  const school = process.argv[2] ?? 'maple'
  const { added } = await addLearningDemo(caller(api), school)
  await addFamilyDemo(caller(api), school)
  console.log(
    added
      ? `Added Class ${grade} ${section} to ${school}. Choose "Sign in with a username" and use ${Object.values(logins).join(', ')}. The sample password is in tools/learning-demo.mjs.`
      : `Class ${grade} ${section} is already in ${school}.`,
  )
}
