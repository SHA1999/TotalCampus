import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Long lists arrive a page at a time. See docs/architecture.md.
export async function listTests({ t, call, read, a, b }) {
  const get = async (path, token = a, status = 200) => {
    const result = await call(path, token)
    assert.equal(result.status, status, path + ' ' + JSON.stringify(result.data))
    return result.data
  }
  const signIn = async (login, role) => {
    const password = randomUUID()
    const saved = await call('crm', a, {
      action: 'staff',
      login,
      password,
      name: 'List ' + role,
      role,
      active: true,
    })
    assert.equal(saved.status, 201, JSON.stringify(saved.data))
    return (await call('login', null, { school: 'maple', login, password })).data.token
  }
  const add = async (values) => {
    const lead = {
      id: randomUUID(),
      student: 'Paged Child',
      guardian: 'Paged Guardian',
      phone: '',
      grade: 5,
      source: 'Referral',
      followUp: null,
      note: '',
      contact: { email: 'paged@example.com' },
      ...values,
    }
    const saved = await call('enquiries', a, lead)
    assert.equal(saved.status, 201, JSON.stringify(saved.data))
    return lead
  }

  await t.test('Opening a page does not send every lead, student or conversation', async () => {
    const workspace = await get('workspace')
    for (const key of ['enquiries', 'students', 'photos']) assert.ok(!(key in workspace), key)
    for (const key of ['contacts', 'deals', 'tasks', 'log', 'media', 'visits'])
      assert.ok(!(key in workspace.crm), key)
    const all = await read(a)
    const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)
    const { counts } = await get('crm/support')
    assert.deepEqual(workspace.waiting, {
      support: counts.open,
      supportLate: counts.overdue,
      followUps: all.enquiries.filter(
        (e) => !['Admitted', 'Lost'].includes(e.stage) && e.followUp && e.followUp <= today,
      ).length,
      tasks: all.crm.tasks.filter((x) => !x.done && x.due <= today).length,
      late: all.crm.tasks.filter((x) => !x.done && x.due < today).length,
      emails: all.crm.log.filter(
        (x) => x.channel === 'Email' && x.direction === 'Inbound' && !x.seen,
      ).length,
    })
  })

  await t.test('Lead pages follow on from each other and match their filters', async () => {
    for (let i = 0; i < 12; i++) await add({ student: 'Paged Child ' + i, grade: 1 + (i % 3) })
    const first = await get('leads?q=paged+child&size=5')
    const second = await get('leads?q=paged+child&size=5&page=1')
    const third = await get('leads?q=PAGED+CHILD&size=5&page=2')
    assert.deepEqual(
      [first, second, third].map((x) => [x.rows.length, x.total]),
      [
        [5, 12],
        [5, 12],
        [2, 12],
      ],
    )
    assert.equal(new Set([first, second, third].flatMap((x) => x.rows.map((e) => e.id))).size, 12)
    assert.equal((await get('leads?q=paged+child&grade=2')).total, 4)
    assert.equal((await get('leads?q=paged+child&stage=Lost')).total, 0)
    assert.equal((await get('leads?q=paged+child&page=99')).rows.length, 0)
    const board = await get('leads?q=paged+child&board=true&size=3')
    assert.deepEqual([board.rows.length, board.lanes], [3, { New: 12 }])
    const { total, stages } = await get('leads/summary')
    const { enquiries } = await read(a)
    assert.equal(total.count, enquiries.length)
    assert.equal(stages.New.count, enquiries.filter((e) => e.stage === 'New').length)
    assert.ok(stages.New.days[15] >= 12)
  })

  await t.test('Special characters are searched for as they are typed', async () => {
    await add({ student: 'Percent 100% Child' })
    assert.equal((await get('leads?q=' + encodeURIComponent('100%'))).total, 1)
    assert.equal((await get('leads?q=' + encodeURIComponent("' OR 1=1 --"))).total, 0)
    assert.equal((await get('students?q=' + encodeURIComponent('%'))).total, 0)
  })

  await t.test(
    'Forms find a lead by name, and warn about a child who is already a lead',
    async () => {
      const lead = await add({ student: 'Findable Child', phone: '9000000777' })
      const [found] = await get('leads/options?q=findable')
      assert.equal(found.id, lead.id)
      assert.equal((await get('leads/options?free=true&q=findable')).length, 1)
      const deal = {
        action: 'deal',
        lead: lead.id,
        title: 'Admission',
        amount: 100,
        probability: 50,
        stage: 'Qualified',
        due: '2027-01-10',
        reason: '',
      }
      assert.equal((await call('crm', a, deal)).status, 201)
      assert.equal((await get('leads/options?free=true&q=findable')).length, 0)
      const twin = async (body, token = a) => (await call('leads/twin', token, body)).data.twin
      assert.equal(
        (await twin({ student: 'findable child', phone: '9000000777' })).student,
        'Findable Child',
      )
      assert.equal(await twin({ student: 'Findable Child', phone: '9000000778' }), null)
      // The other school learns nothing about this family.
      assert.equal(await twin({ student: 'Findable Child', phone: '9000000777' }, b), null)
    },
  )

  await t.test('CRM screens get their own page, totals and linked records', async () => {
    const all = await read(a)
    const people = await get('crm/records?view=people&q=paged+guardian&size=5&page=1')
    assert.deepEqual([people.ids.length, people.total], [5, 14])
    assert.ok(people.contacts.every((c) => people.enquiries.some((e) => e.id === c.lead)))
    const deals = await get('crm/records?view=deals&size=1')
    assert.equal(deals.total, all.crm.deals.length)
    for (const stage of Object.keys(deals.counts)) {
      const mine = all.crm.deals.filter((d) => d.stage === stage)
      assert.equal(deals.counts[stage], mine.length)
      assert.equal(
        deals.amounts[stage],
        mine.reduce((sum, d) => sum + d.amount, 0),
      )
      assert.equal(deals.deals.filter((d) => d.stage === stage).length, 1)
    }
    const open = await get('crm/records?view=tasks&tab=Open')
    assert.equal(open.total, all.crm.tasks.filter((x) => !x.done).length)
    const calls = await get('crm/records?view=calls')
    assert.equal(calls.total, all.crm.log.filter((i) => i.channel === 'Call').length)
    // The latest conversation comes first, and paging through the inbox names every lead once.
    const inbox = await get('crm/records?view=inbox&size=5')
    assert.equal(inbox.ids[0], all.crm.log[0].lead)
    const everyone = []
    for (let page = 0; everyone.length < inbox.total; page++) {
      const { ids } = await get('crm/records?view=inbox&size=500&page=' + page)
      assert.ok(ids.length)
      everyone.push(...ids)
    }
    assert.equal(new Set(everyone).size, all.enquiries.length)
    assert.deepEqual(everyone.slice(0, 5), inbox.ids)
    const last = Math.ceil(inbox.total / 5) - 1
    assert.deepEqual(
      (await get('crm/records?view=inbox&size=5&page=' + last)).ids,
      everyone.slice(last * 5),
    )
  })

  await t.test('Schools and roles keep to their own lists', async () => {
    const [lead] = (await get('leads?q=paged+child')).rows
    const other = await get('crm/records?view=leads&leads=' + lead.id, b)
    assert.deepEqual([other.enquiries, other.contacts, other.log], [[], [], []])
    assert.equal((await get('leads?q=paged+child', b)).total, 0)
    const seller = await signIn('listseller', 'CRM User')
    for (const path of ['leads', 'crm/records?view=people', 'crm/records?view=inbox'])
      assert.equal((await get(path, seller)).total, 0, path)
    assert.equal((await get('leads/summary', seller)).total.count, 0)
    const own = await get('crm/records?view=leads&leads=' + lead.id, seller)
    assert.deepEqual([own.enquiries, own.contacts, own.deals, own.assignments], [[], [], [], []])
    await get('students', seller, 403)
    const teacher = await signIn('listteacher', 'Education User')
    for (const path of [
      'leads',
      'leads/summary',
      'leads/options',
      'crm/records?view=tasks',
      'crm/records?view=leads&leads=' + lead.id,
    ])
      await get(path, teacher, 403)
    assert.equal((await call('leads/twin', teacher, { student: 'Paged Child 1' })).status, 403)
    const roster = await get('students', teacher)
    assert.ok(roster.total > 0)
    // A teacher sees neither the fees nor the lead behind a student.
    for (const key of ['amount', 'due', 'enquiryId'])
      assert.ok(roster.rows.every((s) => !(key in s)))
    assert.ok(!('due' in (await get('students/summary', teacher))))
    const clerk = await signIn('listclerk', 'Accounts User')
    assert.ok((await get('students', clerk)).rows.every((s) => 'due' in s && !('placement' in s)))
    await get('students?section=pending', clerk, 403)
  })

  await t.test('Student pages, totals and section seats agree', async () => {
    const { students, sections } = await read(a)
    const totals = await get('students/summary')
    assert.equal(totals.students, students.length)
    assert.equal(totals.placed, students.filter((s) => s.placement).length)
    assert.equal(totals.unpaid, students.filter((s) => !s.paid).length)
    const sum = (key, rows = students) => rows.reduce((n, s) => n + s[key], 0)
    assert.equal(totals.due, sum('due'))
    assert.equal(totals.billed, sum('amount'))
    assert.equal(
      totals.unpaidFees,
      sum(
        'amount',
        students.filter((s) => !s.paid),
      ),
    )
    assert.equal((await get('students?section=pending')).total, totals.students - totals.placed)
    for (const section of sections) {
      const rolls = await get('erp/sections/' + section.id + '/rolls')
      const active = students.filter((s) => s.placement?.sectionId === section.id)
      assert.equal(section.enrolled, rolls.length)
      assert.equal(section.enrolled - section.archived, active.length)
      for (const s of active)
        assert.ok(rolls.some((x) => x.id === s.id && x.roll === s.placement.roll))
    }
  })

  await t.test('A list request cannot ask for everything', async () => {
    for (const path of [
      'leads?size=100000',
      'leads?size=0',
      'leads?page=-1',
      'leads?school=cedar',
      'students?size=100000',
      'crm/records?view=people&size=100000',
      'crm/records?view=everything',
      'crm/records?view=leads&leads=all',
      'crm/records?view=leads&leads=' + Array.from({ length: 101 }, () => randomUUID()).join(','),
    ])
      await get(path, a, 400)
    for (const path of ['leads', 'leads/summary', 'crm/records?view=inbox', 'students'])
      await get(path, null, 401)
  })

  await t.test('Certificates, places, leave and form searches come a page at a time', async () => {
    const all = await get('erp/certificates?size=200')
    const pages = []
    for (let page = 0; pages.length < all.total; page++)
      pages.push(...(await get('erp/certificates?size=3&page=' + page)).students)
    assert.deepEqual(
      pages.map((s) => s.id),
      all.students.map((s) => s.id).concat(pages.slice(200).map((s) => s.id)),
    )
    const cards = await get('erp/certificates?view=ID+cards')
    const { grade, sectionId } = cards.groups[0]
    assert.ok(cards.students.length)
    assert.ok(cards.students.every((s) => s.grade === grade && s.sectionId === sectionId))
    const one = all.students.find((s) => !s.leftOn)
    const found = await get('erp/certificates?q=' + one.admissionNo.toLowerCase())
    assert.ok(found.students.some((s) => s.id === one.id))
    assert.ok(found.total < all.total)
    // The other school finds nobody by the same admission name.
    const names = async (path, token) => (await get(path, token)).map((s) => s.name)
    const q = encodeURIComponent('Paged Child')
    for (const path of [
      'erp/messages/students',
      'erp/leave/students',
      'erp/services/Transport/students',
    ]) {
      assert.ok((await get(path)).length <= 20, path)
      assert.deepEqual(await names(path + '?q=' + q, b), [], path)
      await get(path + '?size=1000', a, 400)
    }
    const leave = await get('erp/leave?size=1')
    assert.ok(leave.requests.length <= 1 && leave.total >= leave.requests.length)
    await get('erp/services/Hostel?size=100000', a, 400)
  })
}
