import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const fiscal = (day) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 4 ? 1 : 0)
const back = (days) =>
  new Date(Date.parse(today + 'T00:00:00Z') - days * 86_400_000).toISOString().slice(0, 10)
const monthAt = (offset) => {
  const [y, m] = today.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 7)
}

export async function supplyTests({ t, call, a, b, db, scoped, sql }) {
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
  const signIn = async (login, role) => {
    const password = randomUUID()
    const person = { action: 'staff', login, name: login + ' name', active: true, password, role }
    await ok(call('crm', a, person))
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const reader = await signIn('supplyreader', 'Accounts User')
  const teacher = await signIn('supplyteacher', 'Education User')
  const undo = (reason = 'Entered by mistake') => ({ requestId: randomUUID(), reason })
  // Balance of an account over every year, debits less credits.
  const balances = async (token) => {
    const year = fiscal(today)
    const { accounts } = await ok(call('erp/ledger?year=' + year, token))
    return Object.fromEntries(accounts.map((x) => [x.code, x.opening + x.debit - x.credit]))
  }
  const item = async (token, id) =>
    (await ok(call('erp/stock', token))).items.find((x) => x.id === id)

  // The same IDs and codes are used in both schools.
  const supplier = {
    id: randomUUID(),
    name: 'Scholar Supplies',
    phone: '',
    email: '',
    active: true,
    version: 0,
  }
  const paper = {
    id: randomUUID(),
    code: 'PAP-A4',
    name: 'A4 paper',
    unit: 'reams',
    reorderAt: 5,
    active: true,
    version: 0,
  }
  const chalk = {
    ...paper,
    id: randomUUID(),
    code: 'CHALK',
    name: 'Chalk',
    unit: 'boxes',
    reorderAt: 0,
  }
  const order = {
    id: randomUUID(),
    supplierId: supplier.id,
    ordered: today,
    expected: null,
    lines: [
      { kind: 'Stock', itemId: paper.id, quantity: 10, rate: 30000 },
      { kind: 'Asset', name: 'Steel cupboard', quantity: 2, rate: 1200000 },
      { kind: 'Expense', name: 'Fan repair', account: '5030', quantity: 1, rate: 45000 },
    ],
  }
  const bill = (fields) => ({
    id: randomUUID(),
    supplierId: supplier.id,
    orderId: null,
    billNo: 'B-' + randomUUID().slice(0, 8),
    posted: today,
    due: today,
    lines: [{ kind: 'Stock', itemId: paper.id, quantity: 10, rate: 30000 }],
    ...fields,
  })

  await t.test(
    'Suppliers and stock items reject duplicates, stale edits and other roles',
    async () => {
      for (const token of [a, b]) {
        await ok(call('erp/suppliers', token, supplier))
        await ok(call('erp/suppliers', token, supplier))
        await ok(call('erp/stock', token, paper))
        await ok(call('erp/stock', token, chalk))
        const copy = { ...supplier, id: randomUUID(), name: 'SCHOLAR supplies' }
        await fails(409, call('erp/suppliers', token, copy), /already uses/)
        await fails(409, call('erp/stock', token, { ...chalk, id: randomUUID(), name: 'Other' }))
      }
      await ok(call('erp/suppliers', a, { ...supplier, phone: '555 0100', version: 1 }))
      await fails(409, call('erp/suppliers', a, { ...supplier, phone: '555 0199', version: 1 }))
      await fails(400, call('erp/suppliers', a, { ...supplier, email: 'nope', version: 2 }))
      for (const path of ['purchasing', 'stock', 'assets']) {
        await ok(call('erp/' + path, reader))
        await fails(403, call('erp/' + path, teacher))
      }
      await fails(403, call('erp/suppliers', reader, { ...supplier, id: randomUUID(), name: 'No' }))
    },
  )

  await t.test('An order arrives in parts and cannot be over-received', async () => {
    for (const token of [a, b]) {
      const before = await balances(token)
      await ok(call('erp/orders', token, order))
      await ok(call('erp/orders', token, order))
      await fails(409, call('erp/orders', token, { ...order, expected: today }), /request ID/)
      const state = async () =>
        (await ok(call('erp/purchasing', token))).orders.find((x) => x.id === order.id)
      assert.equal((await state()).state, 'Ordered')
      assert.equal((await state()).total, 2745000)
      const first = bill({
        orderId: order.id,
        billNo: 'INV-1',
        lines: [
          { orderLine: 1, quantity: 4, rate: 30000 },
          { orderLine: 2, quantity: 2, rate: 1200000 },
        ],
      })
      await ok(call('erp/supplier-bills', token, first))
      await ok(call('erp/supplier-bills', token, first))
      assert.equal((await state()).state, 'Part received')
      const again = bill({ billNo: 'inv-1' })
      await fails(409, call('erp/supplier-bills', token, again), /already entered/)
      const over = { orderId: order.id, lines: [{ orderLine: 1, quantity: 7, rate: 30000 }] }
      await fails(409, call('erp/supplier-bills', token, bill(over)), /6 of A4 paper left/)
      const twice = { ...over, lines: Array(2).fill({ orderLine: 1, quantity: 1, rate: 30000 }) }
      await fails(400, call('erp/supplier-bills', token, bill(twice)))
      const rest = bill({
        orderId: order.id,
        lines: [
          { orderLine: 1, quantity: 6, rate: 36000 },
          { orderLine: 3, quantity: 1, rate: 45000 },
        ],
      })
      await ok(call('erp/supplier-bills', token, rest))
      assert.equal((await state()).state, 'Received')
      await fails(409, call(`erp/orders/${order.id}/close`, token, {}), /arrived/)
      const after = await balances(token)
      const change = (code) => after[code] - before[code]
      assert.equal(change('1300'), 4 * 30000 + 6 * 36000)
      assert.equal(change('1500'), 2400000)
      assert.equal(change('5030'), 45000)
      assert.equal(change('2000'), -(336000 + 2400000 + 45000))
      assert.equal((await item(token, paper.id)).quantity, 10)
      const { assets } = await ok(call('erp/assets', token))
      assert.equal(assets.filter((x) => x.name === 'Steel cupboard').length, 2)
    }
    const unsent = { ...order, id: randomUUID() }
    await ok(call('erp/orders', a, unsent))
    await ok(call(`erp/orders/${unsent.id}/close`, a, {}))
    const against = bill({ orderId: unsent.id, lines: [{ orderLine: 1, quantity: 1, rate: 1 }] })
    await fails(409, call('erp/supplier-bills', a, against), /closed/)
  })

  await t.test('Bills reject controlled accounts, bad dates and other schools', async () => {
    const line = { kind: 'Expense', name: 'Parcel', quantity: 1, rate: 100 }
    for (const account of ['1300', '2000', '5040', '4000', '9999'])
      await fails(400, call('erp/supplier-bills', a, bill({ lines: [{ ...line, account }] })))
    await fails(400, call('erp/supplier-bills', a, bill({ due: back(1) })), /due date/)
    await fails(400, call('erp/supplier-bills', a, bill({ posted: back(-1), due: back(-1) })))
    await fails(
      400,
      call('erp/supplier-bills', a, bill({ lines: [{ ...line, account: '5990', quantity: 0 }] })),
    )
    await fails(400, call('erp/supplier-bills', a, bill({ school: 'cedar' })))
    const only = { ...supplier, id: randomUUID(), name: 'Cedar only' }
    await ok(call('erp/suppliers', b, only))
    await fails(404, call('erp/supplier-bills', a, bill({ supplierId: only.id })))
    await ok(call('erp/suppliers', b, { ...only, active: false, version: 1 }))
    await fails(400, call('erp/supplier-bills', b, bill({ supplierId: only.id })), /inactive/)
    const journal = (account) => ({
      requestId: randomUUID(),
      posted: today,
      memo: 'Not allowed',
      lines: [
        { account, debit: 100, credit: 0 },
        { account: '1000', debit: 0, credit: 100 },
      ],
    })
    for (const account of ['1300', '1500', '1590', '2000'])
      await fails(400, call('erp/journal', a, journal(account)), /Choose another account/)
  })

  await t.test('Supplier payments stop at the balance and reverse once', async () => {
    const pay = (amount, fields = {}) => ({
      id: randomUUID(),
      posted: today,
      amount,
      method: 'UPI',
      reference: 'R1',
      ...fields,
    })
    for (const token of [a, b]) {
      const owed = bill({
        lines: [{ kind: 'Expense', name: 'Printing', account: '5010', quantity: 4, rate: 2500 }],
      })
      await ok(call('erp/supplier-bills', token, owed))
      const path = `erp/supplier-bills/${owed.id}`
      const before = await balances(token)
      const part = pay(4000)
      await ok(call(path + '/pay', token, part))
      await ok(call(path + '/pay', token, part))
      await fails(409, call(path + '/pay', token, { ...part, amount: 1 }), /request ID/)
      await fails(409, call(path + '/pay', token, pay(6001)), /more than/)
      assert.equal((await ok(call(path, token))).status, 'Part paid')
      await fails(409, call(path + '/cancel', token, undo()), /payments/)
      await ok(call(path + '/pay', token, pay(6000)))
      assert.equal((await ok(call(path, token))).status, 'Paid')
      const after = await balances(token)
      assert.equal(after['2000'] - before['2000'], 10000)
      assert.equal(after['1010'] - before['1010'], -10000)
      for (const payment of (await ok(call(path, token))).payments)
        await ok(call(`erp/supplier-payments/${payment.id}/reverse`, token, undo()))
      await fails(409, call(`erp/supplier-payments/${part.id}/reverse`, token, undo()))
      await ok(call(path + '/cancel', token, undo()))
      await fails(409, call(path + '/pay', token, pay(1)), /cancelled/)
      assert.equal((await balances(token))['5010'], before['5010'] - 10000)
      // The same paper bill can be entered again after a cancellation.
      await ok(call('erp/supplier-bills', token, { ...owed, id: randomUUID() }))
    }
    await fails(403, call('erp/supplier-bills', reader, bill({})))
  })

  await t.test('Stock uses the average cost and never goes below zero', async () => {
    const issue = (quantity, fields = {}) => ({
      id: randomUUID(),
      posted: today,
      quantity,
      to: 'Class 5',
      account: '5010',
      ...fields,
    })
    const count = (expected, counted, rate = null) => ({
      id: randomUUID(),
      posted: today,
      expected,
      counted,
      rate,
      note: 'Shelf count',
    })
    for (const token of [a, b]) {
      const path = `erp/stock/${paper.id}`
      const before = await balances(token)
      // 10 reams worth 3,360 rupees.
      const three = issue(3)
      await ok(call(path + '/issue', token, three))
      await ok(call(path + '/issue', token, three))
      assert.equal((await item(token, paper.id)).value, 336000 - 100800)
      assert.equal((await balances(token))['5010'] - before['5010'], 100800)
      await fails(409, call(path + '/issue', token, issue(8)), /Only 7 reams/)
      await fails(400, call(path + '/issue', token, issue(1, { account: '1300' })))
      await fails(400, call(path + '/issue', token, issue(1, { posted: back(1) })), /later entry/)
      await fails(409, call(path + '/count', token, count(10, 4)), /changed/)
      await ok(call(path + '/count', token, count(7, 5)))
      assert.deepEqual(
        [(await item(token, paper.id)).value, (await item(token, paper.id)).low],
        [168000, true],
      )
      const history = await ok(call(path, token))
      assert.deepEqual(
        history.map((x) => x.undoable),
        [true, false, false, false],
      )
      await fails(409, call(`erp/stock-entries/${three.id}/undo`, token, undo()), /newer/)
      await fails(
        409,
        call(`erp/stock-entries/${history[3].id}/undo`, token, undo()),
        /supplier bill/,
      )
      const back1 = undo()
      await ok(call(`erp/stock-entries/${history[0].id}/undo`, token, back1))
      await ok(call(`erp/stock-entries/${history[0].id}/undo`, token, back1))
      await ok(call(`erp/stock-entries/${three.id}/undo`, token, undo()))
      assert.equal((await item(token, paper.id)).value, 336000)
      await ok(call(path + '/issue', token, issue(10)))
      const empty = await item(token, paper.id)
      assert.deepEqual([empty.quantity, empty.value], [0, 0])

      // Opening stock goes to the general fund, and can be entered again after it is undone.
      const chalkPath = `erp/stock/${chalk.id}`
      await fails(400, call(chalkPath + '/count', token, count(0, 3)), /costs/)
      const opening = count(0, 3, 1001)
      const fund = (await balances(token))['3000']
      await ok(call(chalkPath + '/count', token, opening))
      assert.equal((await balances(token))['3000'], fund - 3003)
      await ok(call(`erp/stock-entries/${opening.id}/undo`, token, undo()))
      await ok(call(chalkPath + '/count', token, count(0, 3, 1000)))
      assert.equal((await ok(call(chalkPath, token)))[0].kind, 'Opening')
      await fails(
        409,
        call('erp/stock', token, { ...chalk, active: false, version: 1 }),
        /remaining/,
      )

      // The stock value always matches the ledger.
      const { items } = await ok(call('erp/stock', token))
      const value = items.reduce((sum, x) => sum + x.value, 0)
      assert.equal((await balances(token))['1300'], value)
    }
    // The cheapest price still gives every movement a value.
    const pin = { ...chalk, id: randomUUID(), code: 'PIN', name: 'Pins' }
    await ok(call('erp/stock', a, pin))
    await ok(
      call(
        'erp/supplier-bills',
        a,
        bill({ lines: [{ kind: 'Stock', itemId: pin.id, quantity: 1, rate: 1 }] }),
      ),
    )
    await ok(call(`erp/stock/${pin.id}/count`, a, count(1, 3)))
    await ok(call(`erp/stock/${pin.id}/count`, a, count(3, 9)))
    await ok(call(`erp/stock/${pin.id}/issue`, a, issue(1)))
    // Two people issue the last stock at once.
    const results = await Promise.all(
      [5, 5].map((n) => call(`erp/stock/${pin.id}/issue`, a, issue(n))),
    )
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
  })

  await t.test('Cancelling a bill takes back its stock and assets', async () => {
    for (const token of [a, b]) {
      const before = await balances(token)
      const wrong = bill({
        lines: [
          { kind: 'Stock', itemId: chalk.id, quantity: 4, rate: 2000 },
          { kind: 'Asset', name: 'Wrong projector', quantity: 1, rate: 500000 },
        ],
      })
      await ok(call('erp/supplier-bills', token, wrong))
      const request = undo()
      const used = { id: randomUUID(), posted: today, quantity: 1, to: 'Office', account: '5010' }
      await ok(call(`erp/stock/${chalk.id}/issue`, token, used))
      await fails(409, call(`erp/supplier-bills/${wrong.id}/cancel`, token, undo()), /newer stock/)
      await ok(call(`erp/stock-entries/${used.id}/undo`, token, undo()))
      await ok(call(`erp/supplier-bills/${wrong.id}/cancel`, token, request))
      await ok(call(`erp/supplier-bills/${wrong.id}/cancel`, token, request))
      assert.deepEqual(await balances(token), before)
      assert.equal((await item(token, chalk.id)).quantity, 3)
      const { assets } = await ok(call('erp/assets', token))
      assert.ok(!assets.some((x) => x.name === 'Wrong projector'))
    }
  })

  await t.test('Assets depreciate by month and leave the accounts when sold', async () => {
    const [m2, m1] = [monthAt(-2), monthAt(-1)]
    const bus = {
      id: randomUUID(),
      name: 'School bus',
      location: 'Yard',
      acquired: m2 + '-15',
      posted: today,
      cost: 1200100,
      opening: 0,
      salvage: 100,
      life: 12,
    }
    const register = async (token, month) =>
      ok(call('erp/assets' + (month ? '?month=' + month : ''), token))
    // Earlier checks close last year at Maple Grove, which holds these months in April and May.
    const open = fiscal(m2) === fiscal(today) ? [a, b] : [b]
    for (const token of open) {
      const before = await balances(token)
      await fails(400, call('erp/assets', token, { ...bus, opening: 1200001 }), /Earlier/)
      await ok(call('erp/assets', token, bus))
      await ok(call('erp/assets', token, bus))
      const find = async () => (await register(token)).assets.find((x) => x.id === bus.id)
      // The cupboards have no useful life yet, so only the bus is due.
      const due = (await register(token, m2)).due
      assert.deepEqual(
        due.map((x) => x.amount),
        [100000],
      )
      const run = (month, total) => ({ id: randomUUID(), month, assets: 1, total })
      await fails(409, call('erp/depreciation', token, run(m2, 1)), /changed/)
      await fails(400, call('erp/depreciation', token, run(monthAt(1), 1)), /ended/)
      const first = run(m2, 100000)
      const second = run(m1, 100000)
      await ok(call('erp/depreciation', token, first))
      await ok(call('erp/depreciation', token, first))
      await ok(call('erp/depreciation', token, second))
      await fails(409, call('erp/depreciation', token, run(m2, 100000)), /already posted/)
      assert.equal((await find()).depreciated, 200000)
      const details = { name: 'School bus', location: 'Gate', salvage: 100, life: 12, version: 1 }
      await fails(409, call('erp/assets/' + bus.id, token, { ...details, life: 24 }), /fixed/)
      await ok(call('erp/assets/' + bus.id, token, details))
      await fails(409, call('erp/assets/' + bus.id, token, { ...details, location: 'Old' }))
      await fails(409, call(`erp/depreciation/${first.id}/reverse`, token, undo()), /latest/)
      await ok(call(`erp/depreciation/${second.id}/reverse`, token, undo()))
      assert.equal((await find()).depreciated, 100000)
      // The next run catches up on the reversed month.
      await ok(call('erp/depreciation', token, run(m1, 100000)))

      const sale = {
        id: randomUUID(),
        how: 'Sold',
        posted: today,
        proceeds: 1100000,
        method: 'Cheque',
        version: 2,
      }
      await fails(409, call(`erp/assets/${bus.id}/dispose`, token, { ...sale, version: 1 }))
      await ok(call(`erp/assets/${bus.id}/dispose`, token, sale))
      await ok(call(`erp/assets/${bus.id}/dispose`, token, sale))
      const after = await balances(token)
      const change = (code) => after[code] - before[code]
      assert.deepEqual(
        ['1500', '1590', '5040', '5050', '1010'].map(change),
        [0, 0, 200000, -99900, 1100000],
      )
      const latest = (await register(token)).runs[0]
      await fails(409, call(`erp/depreciation/${latest.id}/reverse`, token, undo()), /sold/)
      await ok(call(`erp/assets/${bus.id}/restore`, token, undo()))
      assert.equal((await find()).status, 'In use')
      const scrap = { id: randomUUID(), how: 'Scrapped', posted: today, version: 4 }
      await ok(call(`erp/assets/${bus.id}/dispose`, token, scrap))
      assert.equal((await balances(token))['5050'] - before['5050'], 1000100)

      // The register always matches the ledger.
      const { assets } = await register(token)
      const kept = assets.filter((x) => x.status === 'In use')
      const sums = await balances(token)
      assert.equal(
        sums['1500'],
        kept.reduce((sum, x) => sum + x.cost, 0),
      )
      assert.equal(sums['1590'] + kept.reduce((sum, x) => sum + x.depreciated, 0), 0)
    }
  })

  await t.test('Database rules protect purchasing, stock and assets', async () => {
    const as = (user, statement) =>
      scoped(db, { school: 'maple', user }, (tx) => tx.execute(statement))
    const tables = ['suppliers', 'supplier_bills', 'stock_movements', 'assets', 'depreciation_runs']
    for (const name of tables) {
      const { rows } = await as(
        'supplyreader',
        sql.raw(`SELECT DISTINCT school_id FROM campus.${name}`),
      )
      assert.deepEqual(rows, [{ school_id: 'maple' }], name)
      assert.equal(
        (await as('supplyteacher', sql.raw(`SELECT 1 FROM campus.${name}`))).rowCount,
        0,
        name,
      )
    }
    for (const text of [
      'DELETE FROM campus.stock_movements',
      'UPDATE campus.stock_movements SET value=0',
      'UPDATE campus.supplier_bills SET amount=1',
      'UPDATE campus.assets SET cost=1',
      'UPDATE campus.purchase_order_lines SET quantity=1',
    ])
      await assert.rejects(as('staff-maple', sql.raw(text)), undefined, text)
    const changed = await as('supplyreader', sql`UPDATE campus.suppliers SET phone='1'`)
    assert.equal(changed.rowCount, 0)
  })
}
