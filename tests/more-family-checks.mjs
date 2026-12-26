import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)

// Runs after the family checks, which leave a parent with two children in each school.
export async function moreFamilyTests({ t, call, families }) {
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
  const member = async (admin, school, login, role, additional = []) => {
    const password = randomUUID()
    const person = { action: 'staff', login, name: login, active: true, password, role, additional }
    await ok(call('crm', admin, person))
    return (await ok(call('login', null, { school, login, password }))).token
  }
  const send = (admin, child, body) =>
    call('erp/students/' + child.id, admin, { requestId: randomUUID(), ...body })
  // A second guardian of one child, whose link the office has checked.
  const addGuardian = async (admin, child, name, phone) => {
    const added = { action: 'create', name, phone, email: '', relationship: 'Father' }
    const record = await ok(send(admin, child, added))
    return record.guardians.find((x) => x.name === name)
  }
  const verify = (admin, child, { id: guardianId, linkVersion }) => {
    const link = { guardianId, relationship: 'Father', linkVersion, status: 'Verified' }
    return ok(send(admin, child, { action: 'relationship', ...link }))
  }
  const tokenOf = ({ link }) => new URL(link).searchParams.get('t')

  await t.test('The office invites the other parent', async () => {
    const spare = {}
    for (const { school, admin, older, younger } of families) {
      // The phone checks signed her out.
      const parent = await member(admin, school, 'kinparent', 'Parent')
      const father = await addGuardian(admin, younger, 'Imran Sultan', '9744400009')
      const invite = { action: 'invite', guardianId: father.id }
      assert.equal(father.signIn, null)
      await fails(409, send(admin, younger, invite), /Verify this guardian/)
      await verify(admin, younger, father)
      // Not through the record of a child who is not his.
      await fails(404, send(admin, older, invite))
      const clerk = await member(admin, school, 'kinclerk', 'Education User')
      await fails(403, send(clerk, younger, invite))
      await fails(403, send(parent, younger, invite))

      const requestId = randomUUID()
      const find = (record) => record.guardians.find((x) => x.id === father.id)
      const first = find(await ok(send(admin, younger, { ...invite, requestId })))
      assert.match(first.login, /^parent-\d{6}$/)
      assert.ok(first.signIn.link.includes(`/family/${school}/details?t=`))
      assert.ok(Date.parse(first.signIn.ends) - Date.now() > 13 * 86400000)
      // The same request again changes nothing.
      const again = find(await ok(send(admin, younger, { ...invite, requestId })))
      assert.deepEqual(again.signIn, first.signIn)

      // A new link has another second in it, and ends the one before.
      await new Promise((resolve) => setTimeout(resolve, 1100))
      const second = find(await ok(send(admin, younger, invite)))
      assert.equal(second.login, first.login)
      assert.notEqual(second.signIn.link, first.signIn.link)
      const open = (at, { signIn }) =>
        call(`public/family/${at}/details`, null, { token: tokenOf(signIn), digits: '0009' })
      await fails(410, open(school, first))
      await fails(410, open(school === 'maple' ? 'cedar' : 'maple', second))
      const { people } = await ok(open(school, second))
      assert.deepEqual(
        people.map((p) => [p.name, p.role, p.login]),
        [['Imran Sultan', 'Parent', first.login]],
      )
      await fails(410, open(school, second))
      const record = await ok(call('erp/students/' + younger.id, admin))
      assert.deepEqual(
        [find(record).signIn.state, find(record).signIn.link],
        ['Details opened', null],
      )
      // The mother signs in as before and was never sent details.
      const mother = record.guardians.find((x) => x.login === 'kinparent')
      assert.deepEqual([mother.signIn.state, mother.signIn.link], ['Signed in', null])
      const signIn = { school, login: first.login, password: people[0].password }

      // He sees his own child only, and each parent reads their own alerts.
      const { token } = await ok(call('login', null, signIn))
      const home = await ok(call('portal', token))
      assert.deepEqual(
        home.children.map((x) => [x.id, x.relationship]),
        [[younger.id, 'Father']],
      )
      const inbox = await ok(call('portal/notifications', token))
      assert.equal(inbox.unread, 0)
      await fails(403, call('students', token))
      spare[school] = { token, father }
    }
    // The two schools share nothing, also when both invited the same name and number.
    assert.notEqual(spare.maple.token, spare.cedar.token)
  })

  await t.test('Staff who are parents pay for their own children', async () => {
    for (const { school, admin, older, younger } of families) {
      const parent = await member(admin, school, 'kinparent', 'Parent')
      const own = await addGuardian(admin, older, 'Nadia Khan', '9744400010')
      await verify(admin, older, own)
      for (const [login, role] of [
        ['kinteacher', 'Education User'],
        ['kindriver', 'Driver'],
      ]) {
        const token = await member(admin, school, login, role, ['Parent'])
        const workspace = await ok(call('workspace', token))
        assert.equal(workspace.permissions.family, true)
        // Without a link there is nothing to see or pay.
        assert.deepEqual((await ok(call('portal', token))).children, [])
        const link = { action: 'portal', guardianId: own.id }
        await ok(send(admin, older, { ...link, login, current: null }))

        const plan = randomUUID()
        const items = [{ name: 'Tuition', account: '4000', amount: 70_000 }]
        for (const { grade } of [older, younger]) {
          const id = grade === older.grade ? plan : randomUUID()
          const name = login + grade
          await ok(call('erp/fee-plans', admin, { id, year, grade, name, items }))
          const issue = { requestId: randomUUID(), label: name, posted: today, due: today }
          await ok(call(`erp/fee-plans/${id}/issue`, admin, issue))
        }
        const due = async () =>
          (await ok(call('portal/bills', token)))
            .flatMap((x) => x.bills)
            .filter((x) => x.outstanding > 0)
        const open = await due()
        assert.ok(open.some((x) => x.label === login + older.grade))
        const pay = (bills) => call('portal/payments', token, { requestId: randomUUID(), bills })
        // Someone else's child is still refused.
        const others = (await ok(call('portal/bills', parent))).find((x) => x.id === younger.id)
        const foreign = others.bills.find((x) => x.label === login + younger.grade)
        await fails(409, pay([foreign.id]))
        const order = await ok(pay(open.map((x) => x.id)))
        const sandbox = `portal/payments/${order.id}/sandbox`
        const result = await ok(call(sandbox, token, { outcome: 'success' }))
        await ok(call(`portal/payments/${order.id}/confirm`, token, result))
        assert.deepEqual(await due(), [])
        await ok(send(admin, older, { ...link, login: null, current: login }))
        // Taking the link away ends it at once.
        assert.deepEqual((await ok(call('portal', token))).children, [])
      }
      // A teacher without a child here cannot start a family payment.
      const teacher = await member(admin, school, 'kinteacher2', 'Education User')
      await fails(403, call('portal/payments', teacher, { requestId: randomUUID(), bills: [] }))
    }
  })
}
