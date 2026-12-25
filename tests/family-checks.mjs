import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)
const stop = (name, pickup, drop, lat) => ({ name, pickup, drop, place: { lat, lng: 78.4 } })

// One parent with two children, in both schools. In Maple the children go to different branches.
export async function familyTests({ t, call, a, b }) {
  const ok = async (promise) => {
    const result = await promise
    assert.ok([200, 201].includes(result.status), JSON.stringify(result.data))
    return result.data
  }
  const fails = async (status, promise, message) => {
    const result = await promise
    assert.equal(result.status, status, JSON.stringify(result.data))
    if (message) assert.match(result.data.message, message)
  }
  const signIn = async (admin, school, login, role) => {
    const password = randomUUID()
    const person = { action: 'staff', login, name: login, active: true, password, role }
    await ok(call('crm', admin, person))
    return (await ok(call('login', null, { school, login, password }))).token
  }
  const enrol = async (admin, name, grade, phone, branch, several) => {
    const row = {
      student: name,
      birthDate: `${year - grade - 5}-06-15`,
      grade: 'Class ' + grade,
      guardian: 'Farida Sultana',
      relationship: 'Mother',
      phone,
      email: '',
      ...(several && { branch: branch.name }),
    }
    const rows = { kind: 'students', rows: [row], commit: true, requestId: randomUUID() }
    await ok(call('imports', admin, rows))
    const found = await ok(call('students?q=' + encodeURIComponent(name), admin))
    const { id, studentId } = found.rows.find((x) => x.student === name)
    const section = randomUUID()
    const room = { id: section, year, grade, name: 'KIN', capacity: 10, branchId: branch.id }
    await ok(call('erp/sections', admin, room))
    await ok(call(`students/${id}/placement`, admin, { sectionId: section, roll: 1, version: 0 }))
    return { id: studentId, section, grade }
  }
  const bill = async (admin, { grade }, amount) => {
    const plan = randomUUID()
    const items = [{ name: 'Tuition', account: '4000', amount }]
    await ok(call('erp/fee-plans', admin, { id: plan, year, grade, name: 'Kin ' + grade, items }))
    const issue = { requestId: randomUUID(), label: 'Kin term', posted: today, due: today }
    await ok(call(`erp/fee-plans/${plan}/issue`, admin, issue))
  }

  const families = []
  await t.test('One home for all children of a parent', async () => {
    for (const [school, admin] of [
      ['maple', a],
      ['cedar', b],
    ]) {
      const branches = (await ok(call('school/branches', admin))).filter((x) => x.active)
      assert.equal(branches.length > 1, school === 'maple')
      const [main, other = main] = branches
      const parent = await signIn(admin, school, 'kinparent', 'Parent')
      const pupil = await signIn(admin, school, 'kinpupil', 'Student')
      const stranger = await signIn(admin, school, 'kinstranger', 'Parent')
      const older = await enrol(admin, 'Zoya Sultana', 12, '9744400001', main, main !== other)
      const younger = await enrol(admin, 'Adil Sultana', 11, '9744400002', other, main !== other)
      const record = async (child) => ok(call('erp/students/' + child.id, admin))
      const change = (child, body) =>
        ok(call('erp/students/' + child.id, admin, { requestId: randomUUID(), ...body }))
      const { guardians } = await record(older)
      const mother = guardians[0].id
      if (!(await record(younger)).guardians.some((x) => x.id === mother))
        await change(younger, { action: 'link', guardianId: mother, relationship: 'Aunt' })
      for (const child of [older, younger]) {
        const link = async () => (await record(child)).guardians.find((x) => x.id === mother)
        for (const status of ['Pending', 'Verified']) {
          const { linkVersion } = await link()
          const relationship = 'Mother'
          await change(child, {
            action: 'relationship',
            guardianId: mother,
            relationship,
            linkVersion,
            status,
          })
        }
      }
      const portal = { action: 'portal', current: null }
      await change(older, { ...portal, guardianId: mother, login: 'kinparent' })
      await change(younger, { ...portal, guardianId: null, login: 'kinpupil' })
      families.push({ school, admin, parent, pupil, stranger, older, younger, main, other })

      const { children } = await ok(call('portal', parent))
      assert.deepEqual(
        children.map((x) => [x.name, x.branch]),
        [
          ['Zoya Sultana', school === 'maple' ? main.name : null],
          ['Adil Sultana', school === 'maple' ? other.name : null],
        ],
      )
      // A student has no brothers or sisters here, so the branch says nothing.
      const alone = await ok(call('portal', pupil))
      assert.deepEqual(
        alone.children.map((x) => [x.name, x.branch]),
        [['Adil Sultana', null]],
      )
      await bill(admin, older, 300_000)
      await bill(admin, younger, 200_000)
      const seen = await ok(call('portal/today', parent))
      assert.equal(seen.today, today)
      assert.deepEqual(
        seen.children,
        [older, younger].map(({ id }) => ({
          id,
          attendance: null,
          percent: null,
          waiting: 0,
          work: null,
          paper: null,
        })),
      )
      assert.deepEqual(
        (await ok(call('portal/today', pupil))).children.map((x) => x.id),
        [younger.id],
      )
      assert.deepEqual((await ok(call('portal/today', stranger))).children, [])
      assert.deepEqual(await ok(call('portal/bills', stranger)), [])
      for (const path of ['portal/today', 'portal/bills', 'portal/buses'])
        await fails(403, call(path, admin))
    }
  })

  await t.test('One payment covers the bills of all children', async () => {
    for (const { parent, pupil, older, younger, admin } of families) {
      const open = async (token) =>
        (await ok(call('portal/bills', token))).map(({ id, bills }) => [
          id,
          bills.map((x) => x.outstanding),
        ])
      assert.deepEqual(await open(parent), [
        [older.id, [300_000]],
        [younger.id, [200_000]],
      ])
      assert.deepEqual(await open(pupil), [[younger.id, [200_000]]])
      const bills = (await ok(call('portal/bills', parent))).flatMap((x) =>
        x.bills.map((y) => y.id),
      )
      await fails(409, call('portal/payments', pupil, { requestId: randomUUID(), bills }))
      const order = await ok(call('portal/payments', parent, { requestId: randomUUID(), bills }))
      assert.equal(order.amount, 500_000)
      const result = await ok(
        call(`portal/payments/${order.id}/sandbox`, parent, { outcome: 'success' }),
      )
      await ok(call(`portal/payments/${order.id}/confirm`, parent, result))
      assert.deepEqual(await open(parent), [
        [older.id, [0]],
        [younger.id, [0]],
      ])
      // Each child's own record shows their share.
      for (const [child, amount] of [
        [older, 300_000],
        [younger, 200_000],
      ]) {
        const own = await ok(call('portal/students/' + child.id, parent))
        assert.deepEqual(
          own.bills.map((x) => [x.payments[0].method, x.payments[0].amount]),
          [['Online', amount]],
        )
      }
      await fails(403, call('portal/bills', admin))
    }
  })

  await t.test('Leave for several children is saved for all or for none', async () => {
    for (const { parent, pupil, older, younger, stranger } of families) {
      const both = () => [older, younger].map(({ id }) => ({ studentId: id, id: randomUUID() }))
      const day = `${year + 1}-03-02`
      const body = { children: both(), from: day, to: day, reason: 'Family wedding' }
      const leave = async ({ id }) =>
        (await ok(call('portal/students/' + id, parent))).leave.map((x) => [x.from, x.status])
      await fails(400, call('portal/leave', parent, { ...body, children: [] }))
      const [one] = body.children
      await fails(400, call('portal/leave', parent, { ...body, children: [one, one] }))
      await fails(404, call('portal/leave', stranger, body))
      await fails(403, call('portal/leave', pupil, { ...body, children: [body.children[1]] }))
      // The younger one is away already, so nothing is saved for the older one either.
      const own = { id: randomUUID(), from: day, to: day, reason: 'Dentist' }
      await ok(call(`portal/students/${younger.id}/leave`, parent, own))
      await fails(409, call('portal/leave', parent, body), /^Adil Sultana: The student already has/)
      assert.deepEqual(await leave(older), [])
      await ok(call(`portal/students/${younger.id}/leave/${own.id}/cancel`, parent, { version: 1 }))
      // A retry after a lost answer asks once.
      await ok(call('portal/leave', parent, body))
      await ok(call('portal/leave', parent, body))
      assert.deepEqual(await leave(older), [[day, 'Pending']])
      assert.deepEqual(
        (await leave(younger)).filter(([, status]) => status === 'Pending'),
        [[day, 'Pending']],
      )
    }
  })

  await t.test('Children share a bus card, and each branch has its own place', async () => {
    for (const { school, admin, parent, pupil, older, younger, main, other } of families) {
      const route = (name, branchId) => ({
        id: randomUUID(),
        kind: 'Transport',
        name,
        place: '',
        contact: '',
        phone: '',
        capacity: 10,
        fee: 0,
        gst: 0,
        branchId,
        stops: [
          stop('Kin gate', '07:10', '16:05', 17.4),
          stop('Kin lane', '07:20', '15:55', 17.42),
        ],
        active: true,
        version: 0,
      })
      const first = route('Kin one', null)
      const second = route('Kin two', other.id)
      for (const x of [first, second]) await ok(call('erp/services', admin, x))
      const ride = (group, child, name, starts = today) =>
        call(`erp/services/${group.id}/places`, admin, {
          id: randomUUID(),
          studentId: child.id,
          stop: name,
          starts,
        })
      const buses = async (token) =>
        (await ok(call('portal/buses', token))).buses.map((x) => [
          x.route.name,
          x.stop,
          x.children.length,
          x.school?.lat ?? null,
        ])
      const place = async () => {
        const { schools } = await ok(call('erp/transport', admin))
        return schools.find((x) => x.branchId === main.id).place
      }
      const home = await place()
      assert.deepEqual(await buses(parent), [])
      for (const child of [older, younger]) await ok(ride(first, child, 'Kin gate', yesterday))
      assert.deepEqual(await buses(parent), [['Kin one', 'Kin gate', 2, home?.lat ?? null]])
      assert.deepEqual(await buses(pupil), [['Kin one', 'Kin gate', 1, home?.lat ?? null]])
      // Another bus, to the other branch.
      const { places } = await ok(call('erp/services/Transport?q=Adil%20Sultana', admin))
      await ok(call(`erp/places/${places[0].id}/end`, admin, { ends: yesterday, version: 1 }))
      await ok(ride(second, younger, 'Kin lane'))
      const at = { lat: 17.5, lng: 78.5, version: 0 }
      if (school === 'maple') {
        // Nobody put the other branch on the map, so its bus does not claim to go to the main one.
        assert.deepEqual((await buses(parent))[1], ['Kin two', 'Kin lane', 1, null])
        await ok(call('erp/transport/school', admin, { ...at, branchId: other.id }))
        await ok(call('erp/transport/school', admin, { ...at, branchId: other.id }))
        await fails(
          409,
          call('erp/transport/school', admin, { ...at, lat: 17, branchId: other.id }),
          /changed/,
        )
        assert.deepEqual(await buses(parent), [
          ['Kin one', 'Kin gate', 1, home?.lat ?? null],
          ['Kin two', 'Kin lane', 1, 17.5],
        ])
        assert.deepEqual(await place(), home)
      }
      await fails(
        400,
        call('erp/transport/school', admin, { ...at, branchId: randomUUID() }),
        /branch of this school/,
      )
      await fails(
        400,
        call('erp/services', admin, { ...first, branchId: randomUUID(), version: 1 }),
        /branch of this school/,
      )
    }
  })

  await t.test('A notice for one branch reaches the families there', async () => {
    const [{ admin, parent, pupil, main, other }, cedar] = families
    const notice = (title, branchId) => ({
      id: randomUUID(),
      title,
      body: 'Gates open late.',
      audience: 'Families',
      grade: null,
      starts: today,
      ends: null,
      active: true,
      version: 0,
      branchId,
    })
    for (const x of [
      notice('Kin main only', main.id),
      notice('Kin other only', other.id),
      notice('Kin everyone', null),
    ])
      await ok(call('erp/notices', admin, x))
    const titles = async (token) =>
      (await ok(call('portal', token))).notices
        .map((x) => x.title)
        .filter((x) => x.startsWith('Kin'))
        .sort()
    assert.deepEqual(await titles(parent), ['Kin everyone', 'Kin main only', 'Kin other only'])
    assert.deepEqual(await titles(pupil), ['Kin everyone', 'Kin other only'])
    assert.deepEqual(await titles(cedar.parent), [])
    await fails(400, call('erp/notices', cedar.admin, notice('Kin wrong', main.id)), /branch/)
  })
  return families
}
