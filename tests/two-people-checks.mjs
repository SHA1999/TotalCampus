import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const tomorrow = new Date(Date.now() + 86_400_000).toISOString()

// Two people working on the same lead, and a lead and its admission case staying in step.
export async function twoPeopleTests({ t, call, a, b, worker, api, processEvents, scoped, sql }) {
  const ok = async (promise) => {
    const result = await promise
    assert.ok([200, 201].includes(result.status), JSON.stringify(result.data))
    return result.data
  }
  const fails = async (promise, message, status = 409) => {
    const result = await promise
    assert.equal(result.status, status, JSON.stringify(result.data))
    assert.match(result.data.message, message)
  }
  // Of two saves in the same moment, exactly one goes through.
  const oneWins = async (...promises) => {
    const all = await Promise.all(promises)
    const refused = all.filter((r) => r.status === 409)
    assert.equal(refused.length, all.length - 1, JSON.stringify(all))
    return refused[0].data.message
  }
  const signIn = async (login, name, role = 'CRM Manager') => {
    const password = randomUUID()
    await ok(call('crm', a, { action: 'staff', login, name, active: true, password, role }))
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const one = await signIn('desk-one', 'Desk One'),
    two = await signIn('desk-two', 'Desk Two')
  let next = 9_811_000_000
  const phone = () => String(next++)
  const lead = async (more = {}) => {
    const id = randomUUID()
    const entry = {
      student: 'Child ' + id.slice(0, 6),
      guardian: 'Parent ' + id.slice(0, 6),
      source: 'Phone',
      phone: phone(),
      email: '',
      grade: 4,
      followUp: null,
      note: '',
      ...more,
    }
    await ok(call('enquiries', one, { id, ...entry }))
    return { id, ...entry }
  }
  const open = async (id) => {
    const data = await ok(call('crm/records?view=leads&leads=' + id, one))
    return {
      ...data,
      entry: data.enquiries.find((x) => x.id === id),
      contact: data.contacts.find((x) => x.lead === id),
    }
  }
  const edit = (l, seen, changes, token = one) => {
    const { id, ...entry } = l
    return call(
      'enquiries/' + id,
      token,
      {
        ...entry,
        stage: seen.entry.stage,
        version: seen.entry.version,
        contactRevision: seen.contact.revision,
        ...changes,
      },
      'PATCH',
    )
  }
  const settle = async (rounds = 8) => {
    for (let i = 0; i < rounds; i++) await processEvents(worker, api)
  }
  const win = async (more) => {
    const l = await lead(more)
    await ok(call('onboarding/start', one, { lead: l.id }))
    await settle()
    return l
  }
  const kase = (id) => ok(call('onboarding/' + id, one))
  const dealOf = async (id, changes) => {
    const { deals } = await open(id)
    const { id: key, revision, title, amount, due, probability, stage, reason } = deals[0]
    return {
      action: 'deal',
      lead: id,
      id: key,
      revision,
      title,
      amount,
      due,
      probability,
      stage,
      reason,
      ...changes,
    }
  }
  const visit = (l, more = {}) => ({
    action: 'visit',
    id: randomUUID(),
    version: 0,
    lead: l.id,
    kind: 'Campus tour',
    starts: tomorrow,
    host: 'desk-one',
    status: 'Scheduled',
    note: '',
    ...more,
  })

  await t.test('Two people save the same lead, task, deal, visit or organisation', async () => {
    const l = await lead()
    const seen = await open(l.id)
    await oneWins(edit(l, seen, { note: 'From one' }), edit(l, seen, { note: 'From two' }, two))

    const task = { action: 'task', lead: l.id, owner: 'desk-one', title: 'Call', due: today }
    await ok(call('crm', one, { ...task, priority: 'Normal' }))
    const [row] = (await open(l.id)).tasks
    const change = { ...task, id: row.id, revision: row.revision, priority: 'High' }
    const message = await oneWins(
      call('crm', one, { ...change, title: 'Call mother' }),
      call('crm', two, { ...change, owner: 'desk-two' }),
    )
    assert.match(message, /Someone else changed this/)
    // A page from before this rule sends no revision, and is told to refresh.
    await fails(call('crm', one, { ...change, revision: undefined }), /Someone else/)

    // Both tick the task. It is done once, and nobody sees an error.
    const done = { action: 'toggle', id: row.id, done: true }
    await Promise.all([ok(call('crm', one, done)), ok(call('crm', two, done))])
    await settle(2)
    const lines = (await ok(call('enquiries/' + l.id + '/activity', one))).map((x) => x.summary)
    assert.equal(lines.filter((x) => x === 'Task completed').length, 1)

    const deal = {
      action: 'deal',
      lead: l.id,
      title: 'Seat',
      stage: 'Qualified',
      amount: 100000,
      due: today,
      probability: 50,
      reason: '',
    }
    await oneWins(call('crm', one, deal), call('crm', two, deal))
    const now = await dealOf(l.id, {})
    await oneWins(
      call('crm', one, { ...now, amount: 200000 }),
      call('crm', two, { ...now, stage: 'Proposal' }),
    )

    const booked = visit(l)
    await ok(call('crm', one, booked))
    await oneWins(
      call('crm', one, { ...booked, version: 1, status: 'Cancelled' }),
      call('crm', two, { ...booked, version: 1, note: 'Bring papers' }),
    )

    const org = { action: 'org', name: 'Little Steps', city: 'Pune', website: '' }
    const { id } = await ok(call('crm', one, org))
    const kept = (await ok(call('workspace', one))).crm.orgs.find((o) => o.id === id)
    await oneWins(
      call('crm', one, { ...org, id, revision: kept.revision, city: 'Mumbai' }),
      call('crm', two, { ...org, id, revision: kept.revision, name: 'Big Steps' }),
    )
  })

  await t.test('Two people give the same lead to different counsellors', async () => {
    const l = await lead()
    const from = (await open(l.id)).contact.owner
    const give = (token, owner) =>
      call('crm', token, { action: 'reassign', leads: [l.id], owner, from, note: '' })
    const message = await oneWins(give(one, 'desk-one'), give(two, 'desk-two'))
    assert.match(message, /just given this lead to Desk (One|Two)/)
  })

  await t.test('Two desks add the same family in the same moment', async () => {
    const mobile = phone()
    const add = (token, more = {}) =>
      call('enquiries', token, {
        id: randomUUID(),
        student: 'Same Child',
        guardian: 'Same Parent',
        source: 'Walk-in',
        phone: mobile,
        grade: 3,
        checkTwin: true,
        ...more,
      })
    assert.match(await oneWins(add(one), add(two)), /Same Child is already a lead with/)
    // A sister, and a second lead that staff add after they saw the warning, are both fine.
    await ok(add(one, { student: 'Another Child' }))
    await ok(add(two, { checkTwin: false }))
    // Sending the same request again after a lost answer is not a duplicate of itself.
    const again = { id: randomUUID(), student: 'Third Child' }
    await ok(add(one, again))
    await ok(add(one, again))
    // A counsellor who may open only their own leads is told who has the family, and no more.
    const own = await signIn('desk-own', 'Own Leads', 'CRM User')
    const { twin } = await ok(
      call('leads/twin', own, { student: 'another child', phone: mobile, email: '' }),
    )
    assert.equal(twin.id, null)
    assert.ok(twin.owner)
    // The other school does not see the family at all.
    assert.equal(
      (await ok(call('leads/twin', b, { student: 'Another Child', phone: mobile, email: '' })))
        .twin,
      null,
    )
  })

  await t.test('A second child enquires with the same mobile number', async () => {
    const settings = (await ok(call('workspace', a))).crm.capture
    await ok(
      call('crm', a, {
        action: 'capture',
        version: settings.version,
        open: true,
        grades: settings.grades,
        intro: settings.intro,
      }),
    )
    const mobile = phone()
    const enquire = (student, more = {}) =>
      call('public/enquiries/maple', null, {
        id: randomUUID(),
        student,
        guardian: 'Web Parent',
        phone: mobile,
        grade: settings.grades[0],
        ...more,
      })
    const found = async () =>
      (await ok(call('leads?q=' + mobile, a))).rows.map((r) => r.student).sort()
    await ok(enquire('First Child'))
    await Promise.all([ok(enquire('Second Child')), ok(enquire('second child '))])
    assert.deepEqual(
      (await found()).map((x) => x.toLowerCase()),
      ['first child', 'second child'],
    )
    // The same child again is noted on the lead, with the question.
    await ok(enquire('First Child', { note: 'Is there a school bus?' }))
    assert.equal((await found()).length, 2)
    const { rows } = await ok(call('leads?q=' + mobile, a))
    await settle(2)
    const lines = await ok(
      call('enquiries/' + rows.find((r) => r.student === 'First Child').id + '/activity', a),
    )
    assert.ok(
      lines.some((x) => /Enquired again · Website · “Is there a school bus\?”/.test(x.summary)),
    )
    await fails(enquire('Third Child', { phone: '12345' }), /10 digit mobile number/, 400)
    // Closed again, as the checks before this one left it.
    const now = (await ok(call('workspace', a))).crm.capture
    await ok(
      call('crm', a, {
        action: 'capture',
        version: now.version,
        open: settings.open,
        grades: settings.grades,
        intro: settings.intro,
      }),
    )
  })

  await t.test('A lead cannot be closed while its admission case is open', async () => {
    const l = await win()
    const seen = await open(l.id)
    const lost = { stage: 'Lost', lostReason: 'Moved away' }
    await fails(edit(l, seen, lost), /Admission case ADM-.* is open for this lead/)
    await fails(call('crm', one, await dealOf(l.id, { stage: 'Qualified' })), /is open/)
    await fails(call('crm', one, await dealOf(l.id, { stage: 'Lost', reason: 'No' })), /is open/)
    const free = await lead()
    const { changed, skipped } = await ok(
      call('crm', one, { action: 'bulkStage', leads: [l.id, free.id], ...lost }),
    )
    assert.equal(changed, 1)
    assert.match(skipped[0].reason, /is open for this lead/)
    await fails(call('crm', one, visit(free)), /closed as Lost/)
    assert.equal((await kase(l.id)).state, 'Invited')
  })

  await t.test('A correction to the lead reaches its admission case', async () => {
    const l = await win()
    const mobile = phone()
    await ok(
      edit(l, await open(l.id), {
        student: 'Correct Name',
        phone: mobile,
        grade: 5,
        email: 'right@example.org',
      }),
    )
    const c = await kase(l.id)
    assert.deepEqual(
      [c.student, c.phone, c.grade, c.email],
      ['Correct Name', mobile, 5, 'right@example.org'],
    )
    // The link that went to the wrong number no longer opens.
    assert.equal(c.linkPending, true)
    await fails(edit(l, await open(l.id), { phone: '', email: 'x@example.org' }), /needs a mobile/)
  })

  await t.test('Two people merge the same pair in opposite directions', async () => {
    const mobile = phone()
    const first = await lead({ phone: mobile }),
      second = await lead({ phone: mobile, student: first.student })
    await ok(call('crm', one, visit(first)))
    await ok(call('crm', one, visit(second)))
    const merge = (token, keep, remove) =>
      call('crm', token, { action: 'merge', keep: keep.id, remove: remove.id })
    await oneWins(merge(one, first, second), merge(two, second, first))
    const both = [await open(first.id), await open(second.id)]
    const kept = both.filter((x) => x.entry.stage !== 'Lost')
    assert.equal(kept.length, 1)
    assert.equal(kept[0].visits.length, 2)

    const won = await win({ phone: phone() })
    const extra = await lead({ phone: won.phone, student: won.student })
    await fails(merge(one, extra, won), /Keep the lead with the admission case/)
    await ok(merge(one, won, extra))
    assert.equal((await kase(won.id)).state, 'Invited')
  })

  const act = async (id, body, token = one) => {
    const { version } = await kase(id)
    return call('onboarding/' + id, token, { version, ...body })
  }
  await t.test('Win and Lost pressed in the same moment agree in the end', async () => {
    for (let i = 0; i < 6; i++) {
      const l = await lead()
      const seen = await open(l.id)
      await oneWins(
        edit(l, seen, { stage: 'Lost', lostReason: 'Moved away' }),
        call('onboarding/start', two, { lead: l.id }),
      )
      const now = await open(l.id)
      assert.equal(now.entry.stage === 'Lost', now.deals[0]?.stage !== 'Won')
    }
  })

  await t.test('A won lead is Applied, and only a student makes it Admitted', async () => {
    const l = await win()
    const now = await open(l.id)
    assert.deepEqual([now.entry.stage, now.entry.won], ['Applied', true])
    // The stage follows the case while it is open.
    await fails(edit(l, now, { stage: 'New' }), /is open for this lead/)
    // A deal set to Won does the same.
    const d = await lead()
    const deal = { action: 'deal', lead: d.id, title: 'Seat', amount: 0, due: today }
    await ok(call('crm', one, { ...deal, stage: 'Won', probability: 100, reason: '' }))
    assert.equal((await open(d.id)).entry.stage, 'Applied')

    const asSchool = (query) =>
      scoped(api, { school: 'maple', user: 'automation' }, (tx) => tx.execute(query))
    await settle()
    await asSchool(sql`UPDATE campus.onboardings SET submitted='{}' WHERE id=${l.id}`)
    for (const to of ['Activating', 'Completed'])
      await fails(act(l.id, { action: 'move', to, reason: 'Finished' }, a), /No student has been/)
    // A case moved to Admitted by hand before this rule says so, and goes on.
    await asSchool(sql`UPDATE campus.workflow_instances SET state='Completed',status='Completed',
      completed=now() WHERE subject_id=${l.id}`)
    await asSchool(
      sql`UPDATE campus.onboardings SET state='Completed',completed=now() WHERE id=${l.id}`,
    )
    const stuck = await kase(l.id)
    assert.deepEqual([stuck.studentMissing, stuck.actions], [true, ['reopen']])
    await ok(act(l.id, { action: 'reopen' }))
    await settle()
    const again = await kase(l.id)
    assert.deepEqual([again.state, again.studentMissing], ['Review', false])
  })

  await t.test('Win needs a mobile number and a class', async () => {
    const l = await lead({ phone: '', email: 'only@example.org' })
    await fails(call('onboarding/start', one, { lead: l.id }), /Add a mobile number to the lead/)
    assert.deepEqual((await open(l.id)).deals, [])
  })

  await t.test(
    'A cancelled admission closes the lead, and a returning family continues',
    async () => {
      const l = await win()
      const { reference } = await kase(l.id)
      await ok(act(l.id, { action: 'cancel', reason: 'Chose another school' }))
      let now = await open(l.id)
      assert.deepEqual(
        [now.entry.stage, now.entry.lostReason, now.deals[0].stage],
        ['Lost', 'Chose another school', 'Lost'],
      )
      await settle()
      assert.deepEqual((await kase(l.id)).actions, ['reopen'])
      // Opened again from the case. Two people pressing it at once open it once.
      const { version } = await kase(l.id)
      const reopen = { action: 'reopen', version }
      await oneWins(
        call('onboarding/' + l.id, one, reopen),
        call('onboarding/' + l.id, two, reopen),
      )
      await settle()
      now = await open(l.id)
      const again = await kase(l.id)
      assert.deepEqual([now.entry.stage, now.deals[0].stage], ['Applied', 'Won'])
      assert.deepEqual([again.reference, again.state, again.ended], [reference, 'Invited', ''])

      // Through the lead: it is opened again, the class is corrected, and Win continues the case.
      await ok(act(l.id, { action: 'cancel', reason: 'Not this year' }))
      await ok(edit(l, await open(l.id), { stage: 'Contacted', grade: 6 }))
      await ok(call('onboarding/start', one, { lead: l.id }))
      await settle()
      assert.deepEqual(
        [(await kase(l.id)).reference, (await kase(l.id)).state, (await kase(l.id)).grade],
        [reference, 'Invited', 6],
      )

      // At the desk: the same child gets the same case back.
      await ok(act(l.id, { action: 'cancel', reason: 'No answer' }))
      await settle()
      const walk = await ok(
        call('onboarding/walk-in', two, {
          id: randomUUID(),
          student: l.student,
          guardian: l.guardian,
          phone: l.phone,
          grade: 6,
        }),
      )
      assert.deepEqual(walk, { id: l.id, existing: true })
      assert.equal((await kase(l.id)).state, 'Invited')
      // Moving the deal back to Won does the same.
      await ok(act(l.id, { action: 'cancel', reason: 'No answer' }))
      await ok(call('crm', one, await dealOf(l.id, { stage: 'Won', reason: '' })))
      await settle()
      assert.equal((await kase(l.id)).state, 'Invited')
    },
  )

  await t.test('Two people decide one case in the same moment', async () => {
    const l = await win()
    // Without the family's form, the case can't be moved past it.
    for (const to of ['Verifying', 'Review', 'AwaitingPayment', 'CreatingStudent', 'Completed'])
      await fails(
        act(l.id, { action: 'move', to, reason: 'Papers seen at the desk' }, a),
        /form has not been sent yet/,
      )
    const asSchool = (query) =>
      scoped(api, { school: 'maple', user: 'automation' }, (tx) => tx.execute(query))
    // A case that was moved too early before this rule, stopped by the checks.
    await asSchool(sql`UPDATE campus.workflow_instances SET state='Verifying',status='Failed',
      error='The family has not submitted the form.' WHERE subject_id=${l.id}`)
    await asSchool(sql`UPDATE campus.onboardings SET state='Verifying',
      link_expires=now()-interval '1 day' WHERE id=${l.id}`)
    const stuck = await kase(l.id)
    assert.deepEqual([stuck.state, stuck.status], ['Verifying', 'Failed'])
    assert.ok(stuck.actions.includes('fill_in'))
    assert.ok(!stuck.actions.includes('retry'))
    // Filling in the form gets it going again.
    const { link } = await ok(act(l.id, { action: 'fill_in' }))
    assert.match(link, /#s=/)
    await settle()
    const going = await kase(l.id)
    assert.deepEqual([going.state, going.status, going.error], ['Collecting', 'Waiting', ''])
    await asSchool(sql`UPDATE campus.onboardings SET submitted='{}' WHERE id=${l.id}`)
    const review = async () => {
      await ok(act(l.id, { action: 'move', to: 'Review', reason: 'Papers seen at the desk' }, a))
      const { version } = await kase(l.id)
      const back = (token, note) =>
        call('onboarding/' + l.id, token, { action: 'corrections', version, note })
      assert.match(
        await oneWins(back(one, 'Add the photo'), back(two, 'Add the address')),
        /Someone else has just decided this case/,
      )
      await settle()
      assert.equal((await kase(l.id)).state, 'Corrections')
    }
    await review()
    // Back in review without a new form, a decision counts again.
    await review()
  })

  await t.test('Two desks admit one walk-in family, who may already be a lead', async () => {
    const walkIn = (more = {}) => ({
      id: randomUUID(),
      student: 'Desk Child ' + randomUUID().slice(0, 4),
      guardian: 'Desk Parent',
      phone: phone(),
      grade: 5,
      ...more,
    })
    const w = walkIn()
    const both = await Promise.all([
      ok(call('onboarding/walk-in', one, w)),
      ok(call('onboarding/walk-in', two, { ...w, id: randomUUID() })),
    ])
    assert.equal(both[0].id, both[1].id)
    // One person adds the family as a lead while another admits them.
    const x = walkIn()
    const entry = { student: x.student, guardian: x.guardian, phone: x.phone, grade: x.grade }
    await Promise.all([
      ok(call('onboarding/walk-in', one, x)),
      call('enquiries', two, { ...entry, id: randomUUID(), source: 'Phone', checkTwin: true }),
    ])
    assert.equal((await ok(call('leads?q=' + x.phone, one))).rows.length, 1)
    // The class on the lead was missing or different: what the family says at the desk counts.
    const l = await lead({ grade: 3 })
    const here = { student: l.student, guardian: l.guardian, phone: l.phone, grade: 4 }
    assert.equal((await ok(call('onboarding/walk-in', one, walkIn(here)))).id, l.id)
    await settle()
    assert.equal((await kase(l.id)).grade, 4)
    assert.equal((await open(l.id)).entry.grade, 4)
    // The academic year chosen at the desk is the one the case is for.
    const next = new Date().getFullYear() + 1
    const later = await ok(call('onboarding/walk-in', one, walkIn({ year: next })))
    await settle()
    assert.equal((await kase(later.id)).year, next)
    // A counsellor who sees only their own leads is told who has the family.
    const own = await signIn('desk-walk', 'Own Leads Two', 'CRM User')
    const m = await lead()
    await fails(
      call('onboarding/walk-in', own, {
        ...walkIn({ student: m.student, phone: m.phone }),
      }),
      /already a lead with/,
    )
  })
}
