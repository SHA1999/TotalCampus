import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { staffRecordTests } from './staff-record-checks.mjs'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const daysFrom = (n) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10)
const lastMonth = () => {
  const [y, m] = today.split('-').map(Number)
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)
}

function tools(call, a) {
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
  const passwords = {}
  const enter = (login) =>
    call('login', null, { school: 'maple', login, password: passwords[login] })
  const signIn = async (login, role, fields = {}) => {
    passwords[login] = randomUUID()
    const base = { action: 'staff', login, name: login + ' name', active: true }
    await ok(call('crm', a, { ...base, password: passwords[login], role, ...fields }))
    return (await ok(enter(login))).token
  }
  const person = (code, name, fields = {}) => ({
    id: randomUUID(),
    code,
    name,
    designation: 'Teacher',
    department: 'Primary',
    joined: '2020-04-01',
    left: null,
    login: null,
    version: 0,
    ...fields,
  })
  const report = (token, name, query = '') => call(`hrms/reports?report=${name}${query}`, token)
  return { ok, fails, enter, signIn, person, report }
}
const cell = (table, name, label) =>
  table.rows.find((row) => row.cells[0] === name)?.cells[
    table.columns.findIndex((column) => column.label === label)
  ]

// Follows the staff tests: Meera (T-1) and Ravi (T-2) work at Maple and have a final payroll for last month.
export async function staffProfileTests({ t, call, a, b, db, worker, scoped, sql, url }) {
  const { ok, fails, enter, signIn, person, report } = tools(call, a)
  const manager = await signIn('profilemanager', 'HR Manager')
  const clerk = await signIn('profileclerk', 'HR User')
  const plain = await signIn('profileperson', 'Employee')
  const boss = person('P-1', 'Profile Boss', { category: 'Teaching', employment: 'Permanent' })
  const member = person('P-2', 'Profile Member', {
    login: 'profileperson',
    category: 'Teaching',
    employment: 'Contract',
    managerId: boss.id,
    probationEnds: daysFrom(-3),
    workPhone: '98111 00456',
    workEmail: 'member@school.example',
  })
  const details = (fields = {}) => ({
    born: '1990-05-04',
    gender: 'Female',
    bloodGroup: 'O+',
    maritalStatus: 'Married',
    phone: '9811100457',
    email: 'home@family.example',
    currentAddress: '12 Quiet Lane',
    permanentAddress: '9 Old Town',
    contacts: [{ name: 'Asha Member', relationship: 'Sister', phone: '9811100458' }],
    version: 0,
    ...fields,
  })
  const profile = (token, id) => call('hrms/staff/' + id, token)
  const saveDetails = (token, id, body) => call(`hrms/staff/${id}/details`, token, body)
  const saved = async (id) => (await ok(profile(manager, id))).employee
  const change = async (id, fields) => {
    const { accessEnded: _, ...old } = await saved(id)
    return call('hrms/staff', manager, { ...old, ...fields })
  }

  await t.test('A profile keeps work details, a manager and dates that make sense', async () => {
    await ok(call('hrms/staff', manager, boss))
    await ok(call('hrms/staff', manager, member))
    await ok(call('hrms/staff', manager, member))
    const { employee, manager: name, team } = await ok(profile(clerk, member.id))
    assert.deepEqual([employee.workPhone, name, team], ['9811100456', 'Profile Boss', []])
    assert.deepEqual(
      (await ok(profile(clerk, boss.id))).team.map((x) => x.name),
      ['Profile Member'],
    )
    // A screen that does not know the new fields leaves them as they are.
    const older = Object.fromEntries(
      ['id', 'code', 'name', 'designation', 'department', 'joined', 'left', 'login'].map((key) => [
        key,
        member[key],
      ]),
    )
    await ok(call('hrms/staff', manager, { ...older, department: 'primary', version: 1 }))
    const kept = await saved(member.id)
    assert.deepEqual([kept.employment, kept.managerId, kept.version], ['Contract', boss.id, 2])
    await ok(change(member.id, { department: 'Primary' }))
    // A new person gets the spelling that is already in use.
    const other = person('P-3', 'Profile Third', { department: 'PRIMARY', designation: 'teacher' })
    await ok(call('hrms/staff', manager, other))
    const third = await saved(other.id)
    assert.deepEqual([third.department, third.designation], ['Primary', 'Teacher'])
    await fails(400, change(boss.id, { managerId: boss.id }), /themselves/)
    await fails(400, change(boss.id, { managerId: member.id }), /already manages/)
    await fails(400, change(boss.id, { managerId: randomUUID() }), /Choose a manager/)
    await fails(400, change(boss.id, { probationEnds: '2019-01-01' }), /Probation/)
    await fails(400, change(boss.id, { confirmedOn: '2019-01-01' }), /confirmation/)
    await fails(400, change(boss.id, { category: 'Other' }))
    await fails(400, change(boss.id, { branchId: randomUUID() }), /branch of this school/)
    await fails(403, profile(plain, member.id))
    await fails(404, profile(b, member.id))
    await fails(400, profile(manager, 'nobody'))
    // The same person ID can be used in the other school.
    await ok(call('hrms/staff', b, { ...boss, name: 'Cedar Boss' }))
    assert.equal((await saved(boss.id)).name, 'Profile Boss')
  })

  await t.test('Private details are for HR managers and the person only', async () => {
    await fails(403, saveDetails(clerk, member.id, details()))
    await fails(404, saveDetails(b, member.id, details()))
    await fails(400, saveDetails(manager, member.id, details({ born: daysFrom(-400) })), /birth/)
    await fails(400, saveDetails(manager, member.id, details({ phone: '12' })))
    const nobody = [{ name: 'Asha Member', relationship: 'Sister', phone: '' }]
    await fails(400, saveDetails(manager, member.id, details({ contacts: nobody })))
    await ok(saveDetails(manager, member.id, details()))
    await ok(saveDetails(manager, member.id, details()))
    await fails(409, saveDetails(manager, member.id, details({ bloodGroup: 'A+' })))
    await ok(saveDetails(manager, member.id, details({ bloodGroup: 'A+', version: 1 })))
    assert.equal((await ok(profile(manager, member.id))).details.bloodGroup, 'A+')
    const seen = await ok(profile(clerk, member.id))
    assert.deepEqual([seen.details, seen.seesDetails], [null, false])
    const mine = await ok(call('hrms/me', plain))
    assert.deepEqual([mine.details.currentAddress, mine.manager], ['12 Quiet Lane', 'Profile Boss'])
    await fails(403, saveDetails(plain, member.id, details({ version: 2 })))
    // Row security gives the same answer without the API's checks.
    const rows = async (school, user) =>
      (
        await scoped(db, { school, user }, (tx) =>
          tx.execute(sql`SELECT 1 FROM campus.employee_details`),
        )
      ).rows.length
    assert.equal(await rows('maple', 'profilemanager'), 1)
    assert.equal(await rows('maple', 'profileperson'), 1)
    assert.equal(await rows('maple', 'profileclerk'), 0)
    assert.equal(await rows('cedar', 'staff-cedar'), 0)
    // The audit log names what changed and never repeats it.
    const { entries } = await ok(call('auth/audit?category=Record', a))
    const logged = entries.filter((e) => e.entity === 'employee_details')
    assert.deepEqual(logged[0].detail, { blood_group: 'Changed' })
    assert.equal(logged[1].detail.born, 'Added')
    assert.ok(!/Quiet Lane|1990-05-04|9811100457/.test(JSON.stringify(entries)))
  })

  await t.test('Bank and tax numbers are encrypted, masked and logged', async () => {
    const numbers = (fields = {}) => ({
      holder: 'Profile Member',
      account: '0012 3456 789012',
      ifsc: 'hdfc0001234',
      pan: 'abcpd1234e',
      uan: '1000-2000-3000',
      esi: '3112345678',
      version: 0,
      ...fields,
    })
    const save = (token, who, fields) =>
      call(`hrms/staff/${who.id}/pay-details`, token, numbers(fields))
    const show = (token, who) => call(`hrms/staff/${who.id}/pay-details/show`, token, {})
    const rows = async (school, user) =>
      (
        await scoped(db, { school, user }, (tx) =>
          tx.execute(sql`SELECT * FROM campus.employee_pay_details`),
        )
      ).rows
    const trail = async () =>
      (await ok(call('auth/audit?category=Record', a))).entries.filter(
        (e) => e.entity === 'employee_pay_details',
      )

    for (const token of [clerk, plain]) {
      await fails(403, save(token, member))
      await fails(403, show(token, member))
    }
    await fails(404, save(b, member))
    await fails(404, show(b, member))
    await fails(400, save(manager, member, { account: '12345678' }), /9 to 18 digits/)
    await fails(400, save(manager, member, { ifsc: 'HDFC1001234' }), /IFSC/)
    await fails(400, save(manager, member, { pan: 'ABCCD1234E' }), /PAN/)
    await fails(400, save(manager, member, { uan: '12345' }), /UAN/)
    await fails(400, save(manager, member, { esi: '12345678901234567' }), /10 digits/)
    await fails(400, save(manager, member, { ifsc: '' }), /or none of them/)
    await fails(400, save(manager, member, { school: 'cedar' }))
    assert.equal((await ok(show(manager, member))).version, 0)
    assert.equal((await trail()).length, 0)

    await ok(save(manager, member))
    await ok(save(manager, member))
    await fails(409, save(manager, member, { esi: '' }))
    const masked = {
      holder: 'Profile Member',
      account: '•••• 9012',
      ifsc: 'HDFC0001234',
      pan: '•••• 234E',
      uan: '•••• 3000',
      esi: '•••• 5678',
    }
    const { updated, ...pay } = (await ok(profile(manager, member.id))).pay
    assert.ok(updated)
    assert.deepEqual(pay, masked)
    const own = (await ok(call('hrms/me', plain))).pay
    assert.deepEqual({ ...own, updated: undefined }, { ...masked, updated: undefined })
    assert.equal((await ok(profile(clerk, member.id))).pay, null)
    assert.equal((await trail()).length, 1)

    const full = await ok(show(manager, member))
    assert.deepEqual(
      [full.account, full.pan, full.uan, full.version, full.shared],
      ['00123456789012', 'ABCPD1234E', '100020003000', 1, false],
    )
    const [looked, created] = await trail()
    assert.deepEqual(
      [looked.action, looked.actor, looked.record],
      ['Viewed', 'profilemanager', member.id],
    )
    assert.equal(created.detail['bank account'], 'Added')

    // The other numbers belong to one person. A bank account can be shared, and the school is told.
    await fails(409, save(manager, boss, { uan: '', esi: '' }), /has this PAN/)
    await fails(409, save(manager, boss, { pan: '', esi: '' }), /has this UAN/)
    await fails(409, save(manager, boss, { pan: '', uan: '' }), /has this ESI number/)
    await ok(save(manager, boss, { pan: '', uan: '', esi: '' }))
    assert.equal((await ok(show(manager, boss))).shared, true)
    // The other school knows nothing of these numbers and can use them, also for a reused person ID.
    await ok(save(b, boss))
    assert.equal((await ok(show(b, boss))).shared, false)

    await ok(save(manager, member, { esi: '', holder: 'P Member', version: 1 }))
    assert.deepEqual((await trail())[0].detail, { 'ESI number': 'Removed' })

    // Nothing readable is stored, and the same number has another fingerprint in the other school.
    const stored = await rows('maple', 'profilemanager')
    const [cedar] = await rows('cedar', 'staff-cedar')
    assert.equal(stored.length, 2)
    const text = stored.map((r) => JSON.stringify(r) + r.sealed.toString('latin1')).join()
    assert.ok(!/123456789012|ABCPD1234E|100020003000|HDFC|P Member/.test(text))
    assert.ok(!stored.some((r) => r.bank_mark === cedar.bank_mark || r.pan_mark === cedar.pan_mark))
    assert.equal((await rows('maple', 'profileperson')).length, 1)
    assert.equal((await rows('maple', 'profileclerk')).length, 0)
    const { entries } = await ok(call('auth/audit', a))
    assert.ok(!/123456789012|ABCPD1234E|100020003000|3112345678/.test(JSON.stringify(entries)))
    // A row copied to another person does not open as theirs.
    const from = stored.find((r) => r.employee_id === member.id)
    const to = stored.find((r) => r.employee_id === boss.id)
    const put = (sealed) =>
      scoped(db, { school: 'maple', user: 'profilemanager' }, (tx) =>
        tx.execute(
          sql`UPDATE campus.employee_pay_details SET sealed=${sealed} WHERE employee_id=${boss.id}`,
        ),
      )
    await put(from.sealed)
    assert.ok((await show(manager, boss)).status >= 500)
    await put(to.sealed)
    await ok(show(manager, boss))
  })

  const people = { manager, clerk, plain, boss, member }
  await staffRecordTests({ t, call, a, b, db, scoped, sql, url, ok, fails, people, daysFrom })

  await t.test('A sign-in stops after the last day', async () => {
    const leaving = await signIn('leaver', 'HR User')
    const both = await signIn('leaverparent', 'Employee', { additional: ['Parent'] })
    const one = person('P-4', 'Leaver One', { login: 'leaver', left: today })
    const two = person('P-5', 'Leaver Parent', { login: 'leaverparent', left: today })
    await ok(call('hrms/staff', manager, one))
    await ok(call('hrms/staff', manager, two))
    // They still work today.
    await ok(call('hrms/staff', leaving))
    const close = () =>
      scoped(worker, { school: 'maple', user: 'worker' }, (tx) =>
        tx.execute(sql`SELECT campus.close_leavers() AS closed`),
      ).then(({ rows }) => rows[0].closed)
    assert.equal(await close(), 0)
    // A day passes for the first, and the worker finds it. For the other HR enters an earlier day.
    await scoped(db, { school: 'maple', user: 'profilemanager' }, (tx) =>
      tx.execute(sql`UPDATE campus.employees SET left_on=${daysFrom(-1)} WHERE id=${one.id}`),
    )
    assert.equal(await close(), 1)
    assert.equal(await close(), 0)
    assert.ok([401, 403].includes((await call('hrms/staff', leaving)).status))
    assert.notEqual((await enter('leaver')).status, 201)
    assert.equal((await saved(one.id)).accessEnded, true)
    await ok(change(two.id, { left: daysFrom(-1) }))
    assert.ok([401, 403].includes((await call('hrms/me', both)).status))
    const parent = (await ok(enter('leaverparent'))).token
    await fails(403, call('hrms/me', parent))
    // Later tests expect no other parents.
    const closed = { action: 'staff', login: 'leaverparent', name: 'leaver', active: false }
    await ok(call('crm', a, { ...closed, password: '', role: 'Viewer', additional: [] }))
    // An administrator can turn it on again, and it stays on.
    const again = { action: 'staff', login: 'leaver', name: 'leaver', active: true, password: '' }
    await ok(call('crm', a, { ...again, role: 'HR User' }))
    assert.equal(await close(), 0)
    await ok(enter('leaver'))
    // Someone who comes back starts again, and their next last day counts too.
    await ok(change(one.id, { left: null }))
    assert.equal((await saved(one.id)).accessEnded, false)
    await ok(change(one.id, { left: daysFrom(-1) }))
    assert.notEqual((await enter('leaver')).status, 201)
  })

  await t.test('Staff reports count people, days and pay', async () => {
    const strength = await ok(report(clerk, 'strength'))
    const working = (await ok(call('hrms/staff', clerk))).staff.filter(
      (s) => !s.left || s.left >= today,
    )
    assert.equal(strength.figures[0].value, String(working.length))
    assert.equal(strength.tables[0].total.at(-1), working.length)
    assert.equal(
      strength.tables[0].rows.reduce((sum, row) => sum + row.cells.at(-1), 0),
      working.length,
    )
    assert.ok(Number(strength.figures[3].value) >= 0)
    const month = '&month=' + lastMonth()
    const register = (await ok(report(clerk, 'register', month))).tables[0]
    assert.equal(cell(register, 'Ravi Pillai', 'Absent'), 1)
    assert.equal(cell(register, 'Ravi Pillai', 'Half day'), 1)
    assert.equal(cell(register, 'Meera Das', 'Leave'), 1)
    assert.ok(register.rows.every((row) => row.cells.length === register.columns.length))
    const absence = (await ok(report(clerk, 'absence', month))).tables[0]
    assert.deepEqual(
      ['Absent', 'Half days', 'Days marked', 'Attendance'].map((x) =>
        cell(absence, 'Ravi Pillai', x),
      ),
      [1, 1, 2, '25%'],
    )
    const leave = (await ok(report(clerk, 'leave'))).tables[0]
    const left = cell(leave, 'Ravi Pillai', 'Casual leave left')
    assert.equal(left + cell(leave, 'Ravi Pillai', 'Casual leave taken'), 12)
    const moves = await ok(report(clerk, 'movement'))
    assert.ok(moves.tables[1].rows.some((row) => row.cells[0] === 'Leaver One'))
    const waiting = (await ok(report(clerk, 'probation'))).tables[0]
    assert.equal(cell(waiting, 'Profile Member', 'Time left'), 'Overdue by 3 days')
    assert.equal(cell(waiting, 'Profile Member', 'Manager'), 'Profile Boss')
    await ok(change(member.id, { confirmedOn: today }))
    assert.equal((await ok(report(clerk, 'probation'))).tables[0].rows.length, 0)
    const load = (await ok(report(clerk, 'workload'))).tables[0]
    assert.equal(cell(load, 'Profile Member', 'Periods a week'), 0)
    await fails(400, report(clerk, 'register', '&month=2099-01'), /has started/)
    await fails(400, report(clerk, 'unknown'))
    await fails(403, report(plain, 'strength'))
    assert.deepEqual((await ok(report(b, 'register', month))).tables[0].rows.length, 3)
  })

  await t.test('Pay reports match the payslips and stay with HR managers', async () => {
    const month = lastMonth()
    const { slips } = await ok(call('hrms/payroll?month=' + month, manager))
    const net = slips.reduce((sum, slip) => sum + slip.net, 0)
    for (const name of ['salaries', 'comparison', 'cost'])
      await fails(403, report(clerk, name, '&month=' + month))
    const register = await ok(report(manager, 'salaries', '&month=' + month))
    const [table] = register.tables
    assert.equal(table.total.at(-1), net)
    assert.equal(cell(table, 'Meera Das', 'Provident fund'), 180_000)
    assert.deepEqual(register.notes, [])
    const cost = (await ok(report(manager, 'cost', '&month=' + month))).tables[0]
    assert.equal(cost.total[4], net)
    const now = await ok(report(manager, 'comparison'))
    assert.match(cell(now.tables[0], 'Meera Das', 'Why'), /Salary changed/)
    assert.match(now.notes[0], /not final/)
    // Only an administrator can take the rows out, and it is written down.
    await fails(403, call('hrms/reports/download', manager, { report: 'salaries', month }))
    const file = await ok(call('hrms/reports/download', a, { report: 'salaries', month }))
    assert.deepEqual(file.tables, register.tables)
    const [entry] = (await ok(call('auth/audit?category=Download', a))).entries
    assert.equal(entry.entity, 'Staff report')
    assert.match(entry.detail.filters, /^Salary register, /)
    assert.equal(entry.detail.rows, table.rows.length)
  })

  await t.test('The home page counts what waits for HR', async () => {
    const mine = await ok(call('hrms/today', manager))
    assert.ok(mine.working > 0 && mine.incomplete > 0 && mine.noSalary > 0)
    assert.ok(mine.present + mine.unmarked <= mine.working && mine.payroll.net > 0)
    // Meera and Ravi are paid, and nobody has said where.
    assert.ok(mine.noBank > 0)
    const seen = await ok(call('hrms/today', clerk))
    assert.deepEqual([seen.incomplete, seen.noSalary, seen.probation], [undefined, undefined, []])
    assert.deepEqual([seen.noBank, seen.payroll], [undefined, undefined])
    assert.deepEqual(await ok(call('hrms/today', plain)), { today })
  })

  await t.test('Late counts as a day at work, and an import can hold the new columns', async () => {
    const day = lastMonth() + '-01'
    const at = Array.from(
      { length: 28 },
      (_, i) => day.slice(0, 8) + String(i + 1).padStart(2, '0'),
    )
    let list
    for (const x of at) {
      list = await ok(call('hrms/attendance?day=' + x, clerk))
      if (!list.closed && !list.version) break
    }
    const marks = list.staff.map((s) => ({
      employeeId: s.employeeId,
      status: s.fullLeave ? 'Leave' : 'Late',
    }))
    await ok(call('hrms/attendance/' + list.day, clerk, { version: 0, marks }))
    const absence = (await ok(report(clerk, 'absence', '&month=' + lastMonth()))).tables[0]
    assert.equal(cell(absence, 'Profile Member', 'Attendance'), '100%')
    assert.equal(cell(absence, 'Profile Member', 'Late'), 1)
    const row = {
      code: 'P-20',
      name: 'Imported Person',
      designation: 'Clerk',
      department: 'Office',
      joined: '2024-06-01',
      category: 'non-teaching',
      employment: 'Part-time',
      workPhone: '9811100999',
    }
    const send = (rows, commit) =>
      call('imports', manager, { kind: 'staff', rows, commit, requestId: randomUUID() })
    const bad = await ok(send([{ ...row, category: 'Both', workPhone: '1' }], false))
    assert.match(JSON.stringify(bad.errors), /category must be.*|work phone/)
    await ok(send([row], true))
    const { staff } = await ok(call('hrms/staff', manager))
    const added = staff.find((s) => s.code === 'P-20')
    assert.deepEqual([added.category, added.employment], ['Non-teaching', 'Part-time'])
  })
}

// Follows the branch tests, when Maple has the branches Main and Kondapur.
export async function staffBranchTests({ t, call, a }) {
  const { ok, fails, signIn, person, report } = tools(call, a)

  await t.test('HR staff limited to a branch work with its people only', async () => {
    const branches = (await ok(call('school/branches', a))).filter((x) => x.active)
    const [main, second] = [branches.find((x) => x.main), branches.find((x) => !x.main)]
    const manager = await signIn('branchhr', 'HR Manager', { branches: [second.id] })
    const whole = await signIn('wholehr', 'HR Manager')
    const there = person('B-1', 'Main Person', { branchId: main.id, category: 'Teaching' })
    const all = person('B-2', 'Whole School Person', { branchId: null })
    await ok(call('hrms/staff', whole, there))
    await ok(call('hrms/staff', whole, all))
    // Left out, the branch is the only one this manager has.
    const here = person('B-3', 'Second Person')
    await ok(call('hrms/staff', manager, here))
    const names = async (token) =>
      (await ok(call('hrms/staff', token))).staff
        .map((s) => s.name)
        .filter((x) => /Person$/.test(x))
    assert.deepEqual(await names(manager), ['Second Person'])
    assert.equal((await ok(call('hrms/staff/' + here.id, manager))).employee.branchId, second.id)
    for (const other of [there, all]) {
      await fails(404, call('hrms/staff/' + other.id, manager))
      await fails(404, call('hrms/staff', manager, { ...other, branchId: undefined, version: 1 }))
      const lines = [{ name: 'Basic', kind: 'Earning', amount: 100 }]
      await fails(404, call(`hrms/staff/${other.id}/pay-details/show`, manager, {}))
      const paper = { id: randomUUID(), kind: 'Other', title: 'Paper', starts: null, ends: null }
      const body = { ...paper, shared: false, renews: null, version: 0 }
      await fails(404, call(`hrms/staff/${other.id}/documents`, manager, body))
      const salary = { employeeId: other.id, starts: today.slice(0, 7), version: 0, lines }
      await fails(404, call('hrms/salaries', manager, salary))
    }
    await fails(403, call('hrms/staff', manager, person('B-4', 'No', { branchId: main.id })))
    await fails(400, call('hrms/staff', manager, person('B-4', 'No', { branchId: null })), /branch/)
    await fails(409, call('hrms/staff', manager, person('b-1', 'Copy')), /staff number/)
    // A number that somebody at another branch has is refused without saying who has it.
    const numbers = { holder: '', account: '', ifsc: '', uan: '', esi: '', version: 0 }
    const savePan = (token, who, pan) =>
      call(`hrms/staff/${who.id}/pay-details`, token, { ...numbers, pan })
    await fails(404, savePan(manager, there, 'BRNPA1234K'))
    await ok(savePan(whole, there, 'BRNPA1234K'))
    await fails(409, savePan(manager, here, 'BRNPA1234K'), /^Another staff member has this PAN\.$/)
    // Photos follow the same rule.
    const find = (token) =>
      ok(call('photos/find', token, { who: [there, here].map((x) => 'employee:' + x.id) }))
    assert.ok(await find(manager))
    const photo = (id) => call(`photos/employee:${id}/remove`, manager, {})
    await fails(404, photo(there.id))

    // Reports cover the branch, and a payroll needs somebody who sees everyone.
    const strength = await ok(report(manager, 'strength'))
    assert.deepEqual(
      strength.tables.find((x) => x.title === 'By branch').rows.map((row) => row.cells[0]),
      [second.name],
    )
    await fails(403, report(manager, 'strength', '&branch=' + main.id))
    const one = await ok(report(whole, 'strength', '&branch=' + main.id))
    assert.ok(one.tables[0].rows.length)
    const pay = await ok(call('hrms/payroll', manager))
    assert.equal(pay.wholeSchool, false)
    // Nobody in this branch has been paid yet, so its manager sees no payroll of the others.
    assert.equal((await ok(call('hrms/today', manager))).payroll, null)
    assert.ok((await ok(call('hrms/today', whole))).payroll.net > 0)
    const run = { id: randomUUID(), month: today.slice(0, 7), employees: 1, net: 1 }
    await fails(403, call('hrms/payroll', manager, run), /every branch/)
  })

  await t.test('Two branches mark the same day without stopping each other', async () => {
    const main = (await ok(call('school/branches', a))).find((x) => x.main)
    const first = await signIn('mainclerk', 'HR User', { branches: [main.id] })
    const { staff: known } = await ok(call('hrms/staff', first))
    assert.ok(known.length && known.every((s) => s.branchId === main.id))
    const second = await signIn('secondclerk', 'HR User', {
      branches: (await ok(call('school/branches', a))).filter((x) => !x.main).map((x) => x.id),
    })
    // The latest school day that nobody has marked.
    let day
    for (let i = 1; i < 40 && !day; i++) {
      const at = await ok(call('hrms/attendance?day=' + daysFrom(-i), first))
      if (!at.closed && !at.version) day = at.day
    }
    const [one, two] = await Promise.all(
      [first, second].map((token) => ok(call('hrms/attendance?day=' + day, token))),
    )
    const marks = (register, status) => ({
      version: register.version,
      marks: register.staff.map((s) => ({
        employeeId: s.employeeId,
        status: s.fullLeave ? 'Leave' : status,
      })),
    })
    assert.ok(one.staff.length && two.staff.length)
    await ok(call('hrms/attendance/' + day, first, marks(one, 'Present')))
    await ok(call('hrms/attendance/' + day, second, marks(two, 'Late')))
    // A second person at the same branch still gets a conflict.
    await fails(409, call('hrms/attendance/' + day, first, marks(one, 'Absent')))
    const after = await ok(call('hrms/attendance?day=' + day, first))
    assert.ok(after.staff.every((s) => ['Present', 'Leave'].includes(s.status)))
  })
}
