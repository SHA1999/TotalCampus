import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// The owner portal. Runs last, because it pauses a school for a moment.
export async function platformTests({ t, call, a, b, db, scoped, sql }) {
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
  const password = 'platformpassphrase1'
  const signIn = async (school, login) =>
    (await ok(call('login', null, { school, login, password }))).token
  const owner = (await ok(call('demo', null, { school: 'platform' }))).token
  const person = (login, role, more = {}) => ({
    login,
    name: login + ' name',
    role,
    active: true,
    password,
    ...more,
  })
  const schoolOf = async (id) => (await ok(call('platform/schools/' + id, owner))).account
  let manager, viewer

  await t.test('Only the company’s team opens the owner portal', async () => {
    const { permissions } = await ok(call('workspace', owner))
    assert.deepEqual([permissions.apps, permissions.platform], [['Platform'], 'Owner'])
    assert.equal(permissions.schoolAdmin, false)
    for (const path of [
      'platform',
      'platform/schools/maple',
      'platform/plans',
      'platform/invoices',
    ])
      for (const school of [a, b]) await fails(403, call(path, school))
    assert.equal((await ok(call('workspace', a))).permissions.platform, null)
    // The owner is an administrator of nothing at a school, not even of an empty one.
    await fails(403, call('payments/settings', owner))
    await fails(403, call('erp/billing', owner))
    await fails(404, call('public/enquiries/platform', null))
    await fails(404, call('public/schools/PLATFORM', null))
  })

  await t.test('Roles decide who changes what, and an owner always stays', async () => {
    await ok(call('platform/team', owner, person('meeram', 'Manager')))
    await ok(call('platform/team', owner, person('vinayv', 'Viewer')))
    manager = await signIn('platform', 'meeram')
    viewer = await signIn('platform', 'vinayv')
    const plan = {
      id: randomUUID(),
      version: 0,
      name: 'Trust',
      about: '',
      base: 100000,
      perStudent: 1000,
      studentLimit: 5,
      active: true,
    }
    await ok(call('platform', viewer))
    await fails(403, call('platform/plans', viewer, plan))
    await fails(403, call('platform/team', manager, person('sneaky', 'Owner')))
    await fails(403, call('platform/settings', manager, {}))
    await ok(call('platform/plans', manager, plan))
    await ok(call('platform/plans', manager, plan))
    await fails(409, call('platform/plans', manager, { ...plan, id: randomUUID() }), /already/)
    const demote = person('staff-platform', 'Manager', { name: 'Neha Kapoor', password: '' })
    await fails(409, call('platform/team', owner, demote), /needs an owner/)
    // The database refuses as well, whoever asks.
    await assert.rejects(
      scoped(db, { school: 'platform', user: 'staff-platform' }, (tx) =>
        tx.execute(sql`SELECT campus.save_operator('staff-platform','Neha','Viewer',true,NULL)`),
      ),
      (err) => err.cause?.code === '55000',
    )
    await assert.rejects(
      scoped(db, { school: 'platform', user: 'meeram' }, (tx) =>
        tx.execute(sql`SELECT campus.save_operator('meeram','Meera','Owner',true,NULL)`),
      ),
      (err) => err.cause?.code === '42501',
    )
  })

  await t.test('The portal counts each school apart and shows no names', async () => {
    const overview = await ok(call('platform', viewer))
    assert.ok(overview.schools.every((x) => x.school !== 'platform'))
    for (const [id, token] of [
      ['maple', a],
      ['cedar', b],
    ]) {
      const { rows } = await scoped(db, { school: id, user: 'staff-' + id }, (tx) =>
        tx.execute(sql`SELECT (SELECT count(*) FROM (SELECT DISTINCT ON (student_id) active
            FROM campus.annual_enrolments ORDER BY student_id,year DESC) x WHERE active)::int AS students,
          (SELECT count(*) FROM campus.enquiries)::int AS leads`),
      )
      const x = overview.schools.find((s) => s.school === id)
      assert.deepEqual([x.students, x.leads], [rows[0].students, rows[0].leads])
      assert.ok(x.students > 0 && x.staff > 0 && x.seen)
      assert.ok(token)
    }
    const text = JSON.stringify([overview, await ok(call('platform/schools/maple', viewer))])
    const { rows: people } = await scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
      tx.execute(sql`SELECT name FROM campus.students UNION SELECT name FROM campus.guardians`),
    )
    assert.ok(people.length)
    for (const { name } of people) assert.ok(!text.includes(name), name)
    // A school reads none of the portal's tables, and the functions refuse it.
    const asSchool = (query) =>
      scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) => tx.execute(query))
    for (const table of ['school_accounts', 'platform_plans', 'platform_invoices', 'platform_log'])
      assert.equal((await asSchool(sql.raw('SELECT 1 FROM campus.' + table))).rows.length, 0)
    assert.equal((await asSchool(sql`SELECT * FROM campus.platform_names()`)).rows.length, 0)
    for (const f of ['platform_usage(NULL)', 'platform_growth(NULL,12)', 'platform_signins(NULL)'])
      await assert.rejects(
        asSchool(sql.raw('SELECT * FROM campus.' + f)),
        (err) => err.cause?.code === '42501',
      )
    await assert.rejects(
      asSchool(sql`SELECT campus.add_school('evil','Evil','EVIL','Evil',NULL)`),
      (err) => err.cause?.code === '42501',
    )
  })

  await t.test('A manager adds a school that works at once', async () => {
    const school = {
      id: 'lakeview',
      name: 'Lakeview School',
      code: 'LAKE27',
      admin: 'Farah Khan',
      city: 'Kochi',
      phone: '',
      email: '',
      planId: null,
      trialDays: 14,
    }
    await fails(403, call('platform/schools', viewer, school))
    await fails(400, call('platform/schools', manager, { ...school, id: 'platform' }))
    await fails(409, call('platform/schools', manager, { ...school, code: 'MAPLE' }), /code/)
    const made = await ok(call('platform/schools', manager, school))
    assert.equal(made.account.login, 'staff-lakeview')
    await fails(409, call('platform/schools', manager, { ...school, code: 'LAKE28' }), /ID/)
    const first = await ok(call('login', null, { code: 'LAKE27', ...made.account }))
    const space = await ok(call('workspace', first.token))
    assert.equal(space.name, 'Lakeview School')
    assert.equal(space.permissions.schoolAdmin, true)
    const x = await schoolOf('lakeview')
    assert.deepEqual([x.status, x.students, x.plan, x.contact], ['Trial', 0, null, 'Farah Khan'])
    assert.ok(
      !JSON.stringify(await ok(call('platform/activity', owner))).includes(made.account.password),
    )
  })

  await t.test('A school without a trial gets an account but no sign-in here', async () => {
    const school = {
      id: 'hillside',
      name: 'Hillside School',
      code: 'HILL27',
      admin: 'Dev Rao',
      city: '',
      phone: '',
      email: '',
      planId: null,
      trialDays: null,
    }
    await fails(403, call('platform/schools', viewer, school))
    assert.deepEqual(await ok(call('platform/schools', manager, school)), {
      school: 'hillside',
      account: null,
    })
    const x = await schoolOf('hillside')
    assert.deepEqual(
      [x.status, x.trialEnds, x.ownServer, x.placed, x.staff, x.contact, x.codes],
      ['Active', null, true, false, 0, 'Dev Rao', ['HILL27']],
    )
    // Until its server is ready, neither its code nor its public forms lead anywhere.
    await fails(404, call('public/schools/HILL27', null))
    await fails(404, call('public/admissions/hillside', null))
    // Its ID and code are taken all the same.
    await fails(409, call('platform/schools', manager, { ...school, code: 'HILL28' }), /ID/)
    await fails(409, call('platform/schools', manager, { ...school, id: 'hilltop' }), /code/)
    assert.equal((await schoolOf('lakeview')).ownServer, false)
    await assert.rejects(
      scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
        tx.execute(sql`SELECT campus.add_own_server_school('evil','Evil','EVIL')`),
      ),
      (err) => err.cause?.code === '42501',
    )
  })

  await t.test('A paused school is closed to everyone and comes back as it was', async () => {
    const state = async (token, id, status, reason = 'Two invoices unpaid') =>
      call(`platform/schools/${id}/state`, token, {
        version: (await schoolOf(id)).version,
        status,
        reason,
      })
    await fails(403, state(viewer, 'cedar', 'Paused'))
    await fails(400, state(manager, 'cedar', 'Paused', ''), /reason/)
    await ok(state(manager, 'cedar', 'Paused'))
    await fails(423, call('workspace', b), /paused/)
    await fails(423, call('public/admissions/cedar', null), /paused/)
    // Its data and the other school are untouched.
    await ok(call('workspace', a))
    await fails(403, state(manager, 'cedar', 'Closed'))
    await ok(state(owner, 'cedar', 'Closed', 'Left us'))
    await fails(403, state(manager, 'cedar', 'Active'))
    await ok(state(owner, 'cedar', 'Active'))
    await ok(call('workspace', b))
  })

  await t.test('An invoice keeps its price, and no month is billed twice', async () => {
    const plan = (await ok(call('platform/plans', owner))).find((p) => p.name === 'Trust')
    const before = await schoolOf('maple')
    const save = (x, more) =>
      call('platform/schools/' + x.school, manager, {
        version: x.version,
        planId: plan.id,
        discount: 10,
        trialEnds: null,
        manager: 'meeram',
        contact: 'Ananya Rao',
        phone: '',
        email: '',
        city: 'Hyderabad',
        note: '',
        ...more,
      })
    const { account } = await ok(save(before))
    assert.equal(account.monthly, Math.round((100000 + 1000 * account.students) * 0.9))
    assert.equal(account.managerName, 'meeram name')
    await fails(409, save(before), /changed this/)
    await fails(400, save(account, { manager: 'nobody' }), /active member/)
    const invoice = { id: randomUUID(), school: 'maple', month: '2026-10', months: 3 }
    await fails(403, call('platform/invoices', viewer, invoice))
    await fails(400, call('platform/invoices', manager, { ...invoice, school: 'lakeview' }), /plan/)
    const made = await ok(call('platform/invoices', manager, invoice))
    assert.equal(made.amount, account.monthly * 3)
    assert.equal(made.tax, Math.round(made.amount * 0.18))
    assert.match(made.number, /^CW-\d{4}-0001$/)
    assert.equal((await ok(call('platform/invoices', manager, invoice))).number, made.number)
    const again = (more) =>
      call('platform/invoices', manager, { ...invoice, id: randomUUID(), ...more })
    await fails(409, again({ month: '2026-12', months: 1 }), /already covers/)
    await ok(call(`platform/invoices/${made.id}/cancel`, manager, {}))
    const next = await ok(again({ month: '2026-12', months: 1 }))
    assert.match(next.number, /-0002$/)
    await ok(call('platform/plans', manager, { ...plan, schools: undefined, base: 900000 }))
    const listed = await ok(call('platform/invoices', viewer))
    assert.equal(listed.find((x) => x.id === next.id).amount, next.amount)
    const paid = { paid: '2026-12-20', method: 'UPI', reference: 'UTR1' }
    await fails(
      400,
      call(`platform/invoices/${next.id}/paid`, manager, { ...paid, paid: '2099-01-01' }),
    )
    await ok(call(`platform/invoices/${next.id}/paid`, manager, paid))
    await fails(409, call(`platform/invoices/${next.id}/cancel`, manager, {}), /already/)
  })

  await t.test('Someone who leaves the team is out at once', async () => {
    await ok(
      call('platform/team', owner, person('meeram', 'Manager', { active: false, password: '' })),
    )
    await fails(403, call('platform', manager))
    await ok(call('platform', viewer))
  })
}
