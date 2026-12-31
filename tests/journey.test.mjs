import { seedStudent } from './seed-student.mjs'
import { crmTests } from './crm-checks.mjs'
import { academicTests } from './academic-checks.mjs'
import { erpTests } from './erp-checks.mjs'
import { previousDuesTests } from './previous-dues-checks.mjs'
import { termFeeTests } from './term-fee-checks.mjs'
import { progressionTests } from './progression-checks.mjs'
import { studentRecordTests } from './student-record-checks.mjs'
import { financeTests } from './finance-checks.mjs'
import { schoolDayTests } from './school-day-checks.mjs'
import { examTests } from './exam-checks.mjs'
import { staffTests } from './staff-checks.mjs'
import { staffBranchTests, staffProfileTests } from './staff-profile-checks.mjs'
import { supplyTests } from './supply-checks.mjs'
import { shopTests } from './shop-checks.mjs'
import { serviceTests } from './service-checks.mjs'
import { portalTests } from './portal-checks.mjs'
import { learningTests } from './learning-checks.mjs'
import { securityTests } from './security-checks.mjs'
import { onlineFeeTests } from './online-fee-checks.mjs'
import { paymentTests } from './payment-checks.mjs'
import { platformTests } from './platform-checks.mjs'
import { fleetTests } from './fleet-checks.mjs'
import { notificationTests } from './notification-checks.mjs'
import { supportTests } from './support-checks.mjs'
import { admissionTests } from './admission-checks.mjs'
import { assignmentTests } from './assignment-checks.mjs'
import { captureTests } from './capture-checks.mjs'
import { growthTests } from './growth-checks.mjs'
import { onboardingTests } from './onboarding-checks.mjs'
import { enquiryTests } from './enquiry-checks.mjs'
import { twoPeopleTests } from './two-people-checks.mjs'
import { leadImportTests } from './lead-import-checks.mjs'
import { messagingTests } from './messaging-checks.mjs'
import { mailTests } from './mail-checks.mjs'
import { photoTests } from './photo-checks.mjs'
import { listTests } from './list-checks.mjs'
import { readAll } from './records.mjs'
import { storageTests } from './storage-checks.mjs'
import { preschoolTests } from './preschool-checks.mjs'
import { schoolTests } from './school-checks.mjs'
import { busTests } from './bus-checks.mjs'
import { branchTests } from './branch-checks.mjs'
import { branchAccountTests } from './branch-account-checks.mjs'
import { familyTests } from './family-checks.mjs'
import { phoneTests } from './phone-checks.mjs'
import { moreFamilyTests } from './more-family-checks.mjs'
import { familySignInTests } from './family-sign-in-checks.mjs'
import { matchingTests } from './matching-checks.mjs'
import { monitoringTests } from './monitoring-checks.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, readdirSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import { once } from 'node:events'

test('Two-school admission journey with an isolated Postgres cluster', async (t) => {
  mkdirSync('.local', { recursive: true })
  const temp = mkdtempSync(resolve('.local/test-'))
  process.env.TC_HOME = temp
  // These checks cover the school rules with the built-in sign-in. tests/keycloak covers Keycloak.
  process.env.TC_AUTH = 'local'
  process.env.TC_LOG ??= 'off'
  // One session sends far more here than a person can. tests/limits.test.mjs covers the limits.
  process.env.TC_REQUESTS_PER_SESSION = '1000000'
  const sock = createServer().listen(0, '127.0.0.1')
  await once(sock, 'listening')
  process.env.TC_DB_PORT = String(sock.address().port)
  await new Promise((resolve) => sock.close(resolve))
  // On Windows the PostgreSQL server can keep the startup pipe open after pg_ctl exits.
  const ctl = (cmd, cwd = process.cwd()) =>
    execFileSync(process.execPath, [resolve('tools/database.mjs'), cmd], {
      cwd,
      stdio: process.platform === 'win32' && cmd === 'start' ? 'inherit' : 'pipe',
    })
  let api, worker
  t.after(async () => {
    if (api) {
      await api.server.close()
      await api.db.$client.end()
    }
    if (worker) await worker.$client.end()
    ctl('stop')
    rmSync(temp, { recursive: true, force: true })
  })
  // Simulate a populated pre-shell installation. The browser journey covers fresh installs.
  const migrations = 'packages/database/migrations'
  mkdirSync(resolve(temp, migrations), { recursive: true })
  for (const file of readdirSync(migrations).filter((name) => /^00[1-4]_/.test(name))) {
    copyFileSync(resolve(migrations, file), resolve(temp, migrations, file))
  }
  const seed = 'packages/database/seed.sql'
  copyFileSync(seed, resolve(temp, seed))
  ctl('start', temp)
  ctl('seed', temp)
  ctl('seed')
  ctl('seed')
  const { start } = await import('../apps/api/dist/index.js')
  const { connection, scoped, sql } = await import('../packages/database/dist/index.js')
  const domain = await import('../packages/domain/dist/index.js')
  const { checkMailboxes, totp } = domain
  // As the worker does it: cases move on their own, before the messages.
  const processEvents = async (worker, db) => {
    if (db) await domain.moveCases(worker, db)
    return domain.processEvents(worker, db, false)
  }
  api = await start(0)
  worker = connection('worker')
  const url = await api.server.getUrl()
  const call = async (path, token, body, method = body ? 'POST' : 'GET', headers = {}) => {
    const res = await fetch(url + '/' + path, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: await res.json() }
  }
  const login = async (school) => (await call('demo', null, { school })).data.token
  const a = await login('maple'),
    b = await login('cedar')
  const read = (token) => readAll(call, token)
  const original = await read(a)
  const form = {
    student: 'Demo Student',
    guardian: 'Demo Parent',
    source: 'Referral',
    phone: '9000000001',
    grade: 7,
    followUp: null,
    note: 'Test',
    id: randomUUID(),
  }
  await t.test('Auth, input validation and explicit demo accounts', async () => {
    assert.equal((await call('workspace')).status, 401)
    assert.equal((await call('workspace', a.replace('maple', 'cedar'))).status, 401)
    assert.equal((await call('demo', null, { school: 'other' })).status, 400)
    assert.equal((await call('enquiries', a, { ...form, school: 'cedar' })).status, 400)
    assert.equal((await call('enquiries', a, { ...form, grade: 17 })).status, 400)
    assert.equal(original.enquiries.length, 26)
    assert.equal((await read(b)).enquiries.length, 14)
  })
  await t.test('App grants isolate school records and invalidate old sessions', async () => {
    const password = randomUUID(),
      login = 'moduleuser'
    async function grant(role, additional = [], school = 'maple') {
      const result = await call('crm', school === 'maple' ? a : b, {
        action: 'staff',
        login,
        password,
        name: 'Module tester',
        active: true,
        role,
        additional,
      })
      assert.equal(result.status, 201, JSON.stringify(result.data))
      const session = await call('login', null, { school, login, password })
      assert.ok(session.data.token)
      return session.data.token
    }
    const hr = await grant('Employee')
    const other = await grant('CRM Admin', [], 'cedar')
    assert.deepEqual((await read(other)).permissions.apps, ['CRM'])
    assert.deepEqual((await read(hr)).permissions.apps, ['HRMS'])
    assert.deepEqual((await read(hr)).crm.contacts, [])
    assert.deepEqual((await read(hr)).enquiries, [])
    assert.equal((await call('enquiries', hr, form)).status, 403)
    assert.equal((await call('enquiries/' + form.id + '/activity', hr)).status, 403)
    assert.equal((await call('library', hr)).status, 403)
    assert.equal((await call('students/' + form.id + '/demo-receipt', hr, {})).status, 403)
    assert.equal(
      (
        await call('crm', other, {
          action: 'staff',
          login: 'fakeadmin',
          password,
          role: 'Admin',
          active: true,
          name: 'Test',
        })
      ).status,
      403,
    )
    const mixed = await grant('Course Creator', ['HR User'])
    assert.equal((await call('workspace', hr)).status, 403)
    const view = await read(mixed)
    assert.deepEqual(view.permissions.apps, ['LMS', 'HRMS'])
    assert.ok(view.students.every((s) => !('amount' in s) && !('paid' in s) && !('enquiryId' in s)))
    const contractor = await grant('CRM Contractor')
    assert.deepEqual((await read(contractor)).enquiries, [])
    const task = {
      action: 'task',
      title: 'Review file',
      lead: original.enquiries[0].id,
      owner: login,
      priority: 'Normal',
      due: '2026-12-21',
    }
    assert.equal((await call('crm', a, task)).status, 201)
    assert.deepEqual(
      (await read(contractor)).assignments.map((x) => x.title),
      ['Review file'],
    )
    assert.equal((await call('crm', contractor, task)).status, 403)
    const rep = await grant('CRM User')
    assert.deepEqual((await read(rep)).enquiries, [])
    assert.equal((await call('crm', rep, { ...task, owner: 'staff-maple' })).status, 403)
    assert.equal((await call('crm', rep, { ...task, owner: login })).status, 404)
    const accounts = await grant('Accounts User')
    assert.equal((await read(accounts)).permissions.fees, true)
    assert.equal((await call('students/' + form.id + '/demo-receipt', accounts, {})).status, 403)
    assert.equal(
      (
        await call('crm', a, {
          action: 'staff',
          login,
          password,
          name: 'Test',
          active: true,
          role: 'unknown',
        })
      ).status,
      400,
    )
  })
  await t.test('RLS, actor membership and composite references', async () => {
    const db = api.db,
      actor = { school: 'maple', user: 'staff-maple' }
    const count = async (tx) => (await tx.execute(sql`select * from campus.enquiries`)).rows.length
    assert.equal(await count(db), 0)
    assert.equal(await scoped(db, { ...actor, school: 'cedar' }, count), 0)
    assert.equal(await scoped(db, actor, count), 26)
    assert.equal(await count(db), 0)
    await assert.rejects(
      scoped(db, actor, (tx) =>
        tx.execute(
          sql`insert into campus.enquiries(school_id,id,student,guardian,phone,grade,source) values ('cedar',gen_random_uuid(),'Test','Test','9000000001',2,'Website')`,
        ),
      ),
      (e) => e.cause?.code === '42501',
    )
    const foreign = (await read(b)).enquiries[0].id
    await assert.rejects(
      scoped(db, actor, (tx) =>
        tx.execute(
          sql`insert into campus.enrolments(school_id,enquiry_id,grade) values ('maple',${foreign},2)`,
        ),
      ),
      (e) => e.cause?.code === '23503',
    )
    await assert.rejects(
      worker.execute(sql`select * from campus.enquiries`),
      (e) => e.cause?.code === '42501',
    )
  })
  const { id, ...fields } = form
  const change = { ...fields, stage: 'Admitted', version: 1 }
  await t.test('Replay-safe enquiry, sibling phone allowed, school B cannot edit it', async () => {
    for (const res of await Promise.all([call('enquiries', a, form), call('enquiries', a, form)]))
      assert.equal(res.status, 201)
    assert.equal((await read(a)).enquiries.length, 27)
    assert.equal((await call('enquiries', a, { ...form, grade: 8 })).status, 409)
    assert.equal((await call('enquiries/' + id, b, change, 'PATCH')).status, 404)
    assert.equal((await read(b)).enquiries.length, 14)
  })
  let enrolled
  await t.test('Edit lead cannot admit; a student has one enrolment, fee and course', async () => {
    // Staff admit through the admission case (Win), never by setting the stage.
    const edit = await call('enquiries/' + id, a, change, 'PATCH')
    assert.equal(edit.status, 409)
    assert.match(edit.data.message, /Win/)
    await seedStudent({ db: api.db, scoped, sql }, id)
    const roster = (await read(a)).students.filter((s) => s.enquiryId === id)
    assert.equal(roster.length, 1)
    enrolled = roster[0]
    assert.equal(enrolled.amount, 250000)
    assert.equal(enrolled.course, 'Class 7 Foundations')
    assert.equal(enrolled.paid, false)
  })
  await t.test('Receipt requires own school, retries do not duplicate activity', async () => {
    const path = 'students/' + enrolled.id + '/demo-receipt'
    assert.equal((await call(path, b, {})).status, 404)
    assert.equal((await call(path, a, {})).status, 201)
    assert.equal((await call(path, a, {})).status, 201)
    assert.equal((await read(a)).students.find((s) => s.id === enrolled.id).paid, true)
    await Promise.all([processEvents(worker), processEvents(worker)])
    await processEvents(worker)
    const history = 'enquiries/' + id + '/activity'
    // Lead created, the receipt; the stage was set by the fixture, which writes no activity.
    const events = (await call(history, a)).data
    assert.equal(events.length, 2)
    assert.ok(events.every((e) => e.actor && !e.actor.startsWith('staff-')))
    assert.deepEqual((await call(history, b)).data, [])
  })

  await t.test(
    '500 more pupils per school with matching local UUIDs stay in the correct lists',
    async () => {
      const choose = (school) => ({ school, user: 'staff-' + school })
      const populate = (school) =>
        scoped(api.db, choose(school), async (tx) => {
          await tx.execute(sql`WITH incoming AS (
         INSERT INTO campus.enquiries(school_id,id,student,guardian,phone,grade,source,stage)
         SELECT campus.school_ctx(),md5('pupil-'||i)::uuid,campus.school_ctx()||' student '||i,
                'Demo Guardian','9000000001',i%12+1,'Referral','Admitted'
         FROM generate_series(1,500) i RETURNING school_id,id,grade
       ), admitted AS (
         INSERT INTO campus.enrolments(school_id,enquiry_id,grade)
           SELECT school_id,id,grade FROM incoming RETURNING school_id,id
       )
       INSERT INTO campus.invoices(school_id,enrolment_id,amount)
         SELECT school_id,id,250000 FROM admitted`)
        })
      const before = await Promise.all([read(a), read(b)])
      await Promise.all([populate('maple'), populate('cedar')])
      const results = await Promise.all([read(a), read(b)])
      for (const [index, school] of results.entries()) {
        const added = school.students.filter((s) =>
          s.student.startsWith(school.school + ' student '),
        )
        assert.equal(added.length, 500)
        assert.equal(school.students.length, before[index].students.length + 500)
        assert.equal(school.enquiries.length, before[index].enquiries.length + 500)
        assert.equal(
          added.reduce((v, s) => v + s.amount, 0),
          125000000,
        )
        assert.ok(added.every((s) => s.course === 'Class ' + s.grade + ' Foundations'))
      }
    },
  )

  await t.test('Sales user owns a created enquiry and manager can see the whole team', async () => {
    const password = randomUUID()
    const grant = async (role) => {
      const staff = {
        action: 'staff',
        role,
        login: 'salesrep',
        name: 'Sales Rep',
        active: true,
        password,
      }
      assert.equal((await call('crm', a, staff)).status, 201)
      return (await call('login', null, { school: 'maple', login: staff.login, password })).data
        .token
    }
    const rep = await grant('CRM User')
    const id = randomUUID()
    assert.equal((await call('enquiries', rep, { ...form, id })).status, 201)
    assert.deepEqual(
      (await read(rep)).enquiries.map((e) => e.id),
      [id],
    )
    assert.equal((await call('crm', rep, { action: 'field', name: 'Manager only' })).status, 403)
    const manager = await grant('CRM Manager')
    assert.ok((await read(manager)).enquiries.length > 1)
    assert.equal((await call('crm', manager, { action: 'field', name: 'Admin only' })).status, 403)
  })
  await crmTests({
    url,
    api,
    scoped,
    sql,
    t,
    call,
    a,
    b,
    read,
    original,
    form,
    temp,
    worker,
    processEvents,
  })
  await academicTests({ t, call, read, a, b, form, db: api.db, scoped, sql, worker })
  await studentRecordTests({ t, call, read, a, b, form, db: api.db, scoped, sql, worker, original })
  await progressionTests({ t, call, read, a, b, db: api.db, scoped, sql, worker })
  await financeTests({ t, call, read, a, b, db: api.db, scoped, sql, worker })
  await schoolDayTests({ t, call, read, a, b, db: api.db, scoped, sql, worker })
  await examTests({ t, call, read, a, b, db: api.db, scoped, sql, worker })
  await staffTests({ t, call, a, b, db: api.db, scoped, sql, worker })
  await staffProfileTests({ t, call, a, b, db: api.db, scoped, sql, worker, url })
  await supplyTests({ t, call, a, b, db: api.db, scoped, sql })
  await serviceTests({ t, call, a, b, db: api.db, scoped, sql })
  await portalTests({ t, call, read, a, b, db: api.db, scoped, sql })
  const clean = (school = 'maple') =>
    scoped(worker, { school, user: 'worker' }, (tx) => tx.execute(sql`SELECT campus.clean_files()`))
  await learningTests({ t, call, read, a, b, db: api.db, scoped, sql, url, clean })
  await securityTests({ t, call, read, a, b, db: api.db, scoped, sql, totp })
  const parent = await onlineFeeTests({ t, call, read, a, b, url })
  await paymentTests({ t, call, a, b, parent, db: api.db, scoped, sql })
  const book = await shopTests({ t, call, read, a, b, db: api.db, scoped, sql })
  const parents = await notificationTests({ t, call, read, a, b, worker, processEvents })
  await supportTests({ t, call, families: parents, worker, processEvents })
  await admissionTests({ t, call, read, a, b, db: api.db, scoped, sql })
  await assignmentTests({ t, call, read, a, b, db: api.db, scoped, sql, worker })
  await captureTests({ t, call, read, a, b, url, db: api.db, scoped, sql })
  await growthTests({ t, call, read, a, b, worker, db: api.db, scoped, sql })
  await onboardingTests({
    t,
    book,
    call,
    read,
    a,
    b,
    url,
    worker,
    api: api.db,
    processEvents,
    scoped,
    sql,
  })
  await enquiryTests({
    t,
    call,
    read,
    a,
    b,
    url,
    worker,
    api: api.db,
    processEvents,
    scoped,
    sql,
  })
  await twoPeopleTests({ t, call, a, b, worker, api: api.db, processEvents, scoped, sql })
  await leadImportTests({ t, call, read, a, b })
  await photoTests({
    t,
    call,
    read,
    a,
    b,
    url,
    worker,
    db: api.db,
    processEvents,
    scoped,
    sql,
  })
  await listTests({ t, call, read, a, b })
  await storageTests({ t, call, read, a, b, url, worker, api: api.db, processEvents, scoped, sql })
  await messagingTests({
    t,
    call,
    read,
    a,
    b,
    url,
    temp,
    worker,
    api: api.db,
    processEvents,
    scoped,
    sql,
  })
  await mailTests({
    t,
    call,
    read,
    url,
    temp,
    worker,
    api: api.db,
    checkMailboxes,
    processEvents,
    scoped,
    sql,
  })
  await preschoolTests({ t, call, read, a, b, db: api.db, scoped, sql })
  await schoolTests({ t, call, url, a, b })
  await erpTests({ t, call, url, read, a, b, db: api.db, scoped, sql })
  await previousDuesTests({ t, call, a, b, db: api.db, scoped, sql })
  await termFeeTests({ t, call, a, b, url, db: api.db, worker, processEvents, scoped, sql })
  await busTests({ t, call, a, b, db: api.db, worker, scoped, sql })
  await matchingTests({ t, call, a, b, db: api.db, scoped, sql, url, worker, processEvents })
  // One school has several branches from here on.
  await branchTests({ t, call, read, a, b, db: api.db, scoped, sql, url, worker, processEvents })
  await staffBranchTests({ t, call, a })
  await branchAccountTests({ t, call, read, a, b, db: api.db, scoped, sql })
  const families = await familyTests({ t, call, a, b })
  await phoneTests({ t, call, families, db: api.db, worker, processEvents, scoped, sql })
  await moreFamilyTests({ t, call, families })
  await familySignInTests({ t, call, families, api: api.db, worker, processEvents, scoped, sql })
  await monitoringTests({ t, call, a, b, api: api.db, worker, sql })
  await platformTests({ t, call, a, b, db: api.db, scoped, sql })
  await fleetTests({ t, call, a, url, temp, db: api.db, scoped, sql })
})
