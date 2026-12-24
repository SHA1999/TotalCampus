import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Uploading, undoing and downloading lists of leads.
export async function leadImportTests({ t, call, read, a, b }) {
  const ok = async (promise) => {
    const result = await promise
    assert.ok([200, 201].includes(result.status), JSON.stringify(result.data).slice(0, 500))
    return result.data
  }
  const fails = async (status, promise, message) => {
    const result = await promise
    assert.equal(result.status, status, JSON.stringify(result.data).slice(0, 500))
    if (message) assert.match(result.data.message, message)
  }
  const crm = (token, cmd) => call('crm', token, cmd)
  const member = async (login, role, extra = {}) => {
    const password = randomUUID()
    await ok(
      crm(a, {
        action: 'staff',
        login,
        name: login + ' name',
        active: true,
        password,
        role,
        ...extra,
      }),
    )
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const list = (rows, extra = {}) => ({
    requestId: randomUUID(),
    fileName: 'fair.xlsx',
    origin: 'Pune education fair',
    source: 'Uploaded list',
    campaign: '',
    owner: '',
    replyDays: 7,
    automate: false,
    includeClosed: false,
    rows,
    ...extra,
  })
  const save = (token, body) => call('leads/imports', token, body)
  const count = async (token) => (await read(token)).enquiries.length
  const first = await member('listowner1', 'Counsellor')
  await member('listowner2', 'Counsellor')

  await t.test(
    'A bare list is checked first, then only its good rows become New leads',
    async () => {
      const before = await count(a)
      const rows = [
        { guardian: 'Ramesh Kumar', phone: '+91 97000 00001' },
        { guardian: 'Sunita Rao', phone: '97000-00002', grade: 'Class VI', note: 'City: Pune' },
        { guardian: 'Ramesh K', phone: '9700000001' },
        { guardian: 'No Number' },
        { guardian: 'Short Number', phone: '12345' },
        { guardian: 'Broken Excel', phone: '9.7E+09' },
        { guardian: 'Sunita Rao', student: 'Second Child', phone: '9700000003' },
        { guardian: 'Sunita Rao', student: 'Third Child', phone: '9700000003' },
      ]
      const check = await ok(call('leads/imports/check', a, { rows }))
      assert.equal(check.ready, 4)
      assert.deepEqual(
        check.rows.map((r) => [r.index, r.status]),
        [
          [2, 'Repeat'],
          [3, 'Fix'],
          [4, 'Fix'],
          [5, 'Fix'],
        ],
      )
      assert.equal(check.rows[0].twin, 0)
      assert.equal(await count(a), before)

      const body = list(rows)
      assert.equal((await ok(save(a, body))).saved, 4)
      // Sent again after a lost connection.
      assert.equal((await ok(save(a, body))).saved, 4)
      const { enquiries } = await read(a)
      assert.equal(enquiries.length, before + 4)
      const bare = enquiries.find((e) => e.phone === '9700000001')
      assert.deepEqual(
        [bare.guardian, bare.student, bare.grade, bare.stage, bare.source],
        ['Ramesh Kumar', 'Child of Ramesh Kumar', null, 'New', 'Uploaded list'],
      )
      const full = enquiries.find((e) => e.phone === '9700000002')
      assert.deepEqual([full.grade, full.note], [6, 'City: Pune'])
      const again = await ok(call('leads/imports/check', a, { rows }))
      assert.equal(again.ready, 0)
      assert.equal(again.rows[0].lead, bare.id)
    },
  )

  await t.test(
    'Only CRM admins and managers upload, and only CRM admins download, which is logged',
    async () => {
      const manager = await member('listmanager', 'CRM Manager')
      const rows = [{ guardian: 'Role Check', phone: '9700000010' }]
      await fails(403, save(first, list(rows)))
      await fails(403, call('leads/imports/check', first, { rows }))
      await fails(403, call('leads/imports', first))
      assert.equal((await ok(save(manager, list(rows)))).saved, 1)
      const id = (await read(a)).enquiries.find((e) => e.phone === '9700000010').id
      const everything = { q: '', stage: '', grade: null, source: '', owner: '', ready: false }
      const ask = { leads: [id], filter: everything }
      await fails(403, call('leads/download', manager, ask))
      const [row] = await ok(call('leads/download', a, ask))
      assert.deepEqual([row.guardian, row.phone, row.stage], ['Role Check', '9700000010', 'New'])
      const find = (filter) =>
        call('leads/download', a, { leads: [], filter: { ...everything, ...filter } })
      assert.equal((await ok(find({}))).length, await count(a))
      assert.equal((await ok(find({ q: '9700000010', stage: 'New', grade: 0 }))).length, 1)
      assert.deepEqual(
        [...new Set((await ok(find({ source: 'Website' }))).map((r) => r.source))],
        ['Website'],
      )
      await fails(404, find({ q: '9700000010', grade: 5 }))
      // Rows to fix never reach the server, but taking them away is still for admins and logged.
      const fix = { rows: 3, fileName: 'fair.xlsx' }
      await fails(403, call('leads/imports/fix/download', manager, fix))
      await fails(400, call('leads/imports/fix/download', a, { ...fix, rows: 0 }))
      await ok(call('leads/imports/fix/download', a, fix))
      const { entries } = await ok(call('auth/audit?category=Download', a))
      assert.deepEqual(
        entries.slice(0, 2).map((e) => [e.entity, e.detail, e.actor, e.ip]),
        [
          ['Rows to fix', { rows: 3, filters: 'From fair.xlsx' }, 'staff-maple', '127.0.0.1'],
          [
            'Leads',
            { rows: entries[1].detail.rows, filters: 'Website' },
            'staff-maple',
            '127.0.0.1',
          ],
        ],
      )
      // Refused downloads left nothing behind.
      assert.ok(entries.every((e) => e.actor === 'staff-maple'))
      // Another school sees neither the lead nor the upload, and may add the same person.
      await fails(404, call('leads/download', b, ask))
      assert.equal((await ok(call('leads/imports', b))).length, 0)
      assert.equal((await ok(call('leads/imports/check', b, { rows }))).ready, 1)
      const [upload] = await ok(call('leads/imports', a))
      await fails(404, call('leads/imports/' + upload.id + '/undo', b, {}))
      await fails(400, save(a, list(rows, { school: 'cedar' })))
      await fails(400, save(a, list(rows, { owner: 'staff-cedar' })), /active counsellor/)
    },
  )

  await t.test('A lead without a class needs one before Applied', async () => {
    const e = (await read(a)).enquiries.find((x) => x.phone === '9700000001')
    const change = (extra) =>
      call(
        'enquiries/' + e.id,
        a,
        {
          student: e.student,
          guardian: e.guardian,
          phone: e.phone,
          grade: e.grade,
          source: e.source,
          followUp: e.followUp,
          note: e.note,
          stage: e.stage,
          version: e.version,
          ...extra,
        },
        'PATCH',
      )
    await fails(400, change({ stage: 'Applied' }), /class/i)
    await ok(change({ note: 'Called once' }))
    await ok(change({ version: e.version + 1, stage: 'Applied', grade: 4 }))
  })

  await t.test('Owners share a list and get one alert each', async () => {
    const rule = {
      action: 'rule',
      id: randomUUID(),
      version: 0,
      name: 'Uploaded lists',
      active: true,
      priority: 1,
      sources: ['Uploaded list'],
      gradeFrom: -4,
      gradeTo: 12,
      campaign: '',
      days: [],
      hourFrom: 0,
      hourTo: 24,
      escalation: 'None',
      method: 'Round robin',
      pool: ['listowner1', 'listowner2'],
      cap: null,
      fallback: null,
      hours: 24,
    }
    await ok(crm(a, rule))
    const rows = Array.from({ length: 10 }, (_, i) => ({
      guardian: 'Shared Parent ' + 'ABCDEFGHIJ'[i],
      phone: String(9710000000 + i),
    }))
    await ok(save(a, list(rows, { origin: 'Shared list' })))
    const { crm: data } = await read(a)
    const owners = data.contacts.filter((c) => c.phone.startsWith('971000000')).map((c) => c.owner)
    assert.equal(owners.filter((o) => o === 'listowner1').length, 5)
    assert.equal(owners.filter((o) => o === 'listowner2').length, 5)
    const mine = (await read(first)).crm.alerts.filter((x) => x.body.includes('Shared list'))
    assert.equal(mine.length, 1)
    assert.match(mine[0].body, /^5 new leads for you/)
  })

  await t.test('Undo removes untouched leads and keeps the ones someone worked on', async () => {
    const before = await count(a)
    const rows = ['A', 'B', 'C'].map((x, i) => ({
      guardian: 'Undo Parent ' + x,
      phone: String(9720000000 + i),
    }))
    const body = list(rows)
    await ok(save(a, body))
    const e = (await read(a)).enquiries.find((x) => x.phone === '9720000001')
    await ok(
      call(
        'enquiries/' + e.id,
        a,
        {
          student: e.student,
          guardian: e.guardian,
          phone: e.phone,
          grade: 2,
          source: e.source,
          followUp: null,
          note: 'Spoke to them',
          stage: 'New',
          version: e.version,
        },
        'PATCH',
      ),
    )
    const undone = await ok(call('leads/imports/' + body.requestId + '/undo', a, {}))
    assert.deepEqual(undone, { removed: 2, kept: 1 })
    assert.equal(await count(a), before + 1)
    await fails(409, call('leads/imports/' + body.requestId + '/undo', a, {}))
  })

  await t.test('A full list of 1,000 saves quickly and one more row is refused', async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      guardian: 'Full List Parent',
      phone: String(9730000000 + i),
    }))
    await fails(400, save(a, list([...rows, { guardian: 'Extra', phone: '9739999999' }])))
    const body = list(rows)
    const started = Date.now()
    assert.equal((await ok(save(a, body))).saved, 1000)
    assert.ok(Date.now() - started < 10000, 'saved in ' + (Date.now() - started) + ' ms')
    assert.deepEqual(await ok(call('leads/imports/' + body.requestId + '/undo', a, {})), {
      removed: 1000,
      kept: 0,
    })
  })
}
