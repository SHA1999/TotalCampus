import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)

// Runs after the online fee checks. Uses section DAY of each school. Returns a book for the onboarding checks.
export async function shopTests({ t, call, read, a, b, db, scoped, sql }) {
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
  const reader = await signIn('shopreader', 'Accounts User')
  const teacher = await signIn('shopteacher', 'Education User')
  const undo = (reason = 'Wrong size') => ({ requestId: randomUUID(), reason })
  // Checks that the books balance, and that stock and unpaid bills match the ledger.
  const balances = async (token) => {
    const { accounts } = await ok(call('erp/ledger?year=' + year, token))
    const sums = Object.fromEntries(accounts.map((x) => [x.code, x.opening + x.debit - x.credit]))
    const { items } = await ok(call('erp/stock', token))
    assert.equal(
      sums['1300'],
      items.reduce((sum, x) => sum + x.value, 0),
    )
    assert.equal(sums['1200'], (await ok(call('erp/billing', token))).summary.outstanding)
    return sums
  }
  const size = (name, code, price) => ({
    id: randomUUID(),
    size: name,
    code,
    price,
    reorderAt: 2,
    active: true,
  })
  // The same IDs are used in both schools.
  const shirt = {
    id: randomUUID(),
    name: 'School shirt',
    kind: 'Uniform',
    active: true,
    version: 0,
    sizes: [size('28', 'SHIRT-28', 45000), size('30', 'SHIRT-30', 48000)],
  }
  const book = {
    id: randomUUID(),
    name: 'Maths book',
    kind: 'Book',
    active: true,
    version: 0,
    sizes: [size('', 'BK-MATHS', 20000)],
  }
  const [small, large] = shirt.sizes
  const count = (counted, rate) => ({
    id: randomUUID(),
    posted: today,
    expected: 0,
    counted,
    rate,
    note: 'Opening stock',
  })
  const product = async (token, id) =>
    (await ok(call('erp/shop', token))).products.find((x) => x.id === id)
  const schools = []
  for (const [token, school] of [
    [a, 'maple'],
    [b, 'cedar'],
  ]) {
    const { sections, students } = await read(token)
    const section = sections.find((s) => s.name === 'DAY' && s.year === year)
    const pupil = students.find((s) => s.placement?.sectionId === section.id)
    schools.push({ token, school, section, pupil })
  }
  const sale = (s, fields = {}) => ({
    requestId: randomUUID(),
    studentId: s.pupil.studentId,
    posted: today,
    due: today,
    lines: [
      { itemId: small.id, quantity: 2, price: 45000 },
      { itemId: book.sizes[0].id, quantity: 1, price: 20000 },
    ],
    handOver: true,
    payment: null,
    ...fields,
  })

  await t.test(
    'Uniforms and books have sizes and prices, and refuse clashes and stale edits',
    async () => {
      for (const token of [a, b]) {
        await ok(call('erp/shop/products', token, shirt))
        await ok(call('erp/shop/products', token, shirt))
        await ok(call('erp/shop/products', token, book))
        await ok(call(`erp/stock/${small.id}/count`, token, count(5, 30001)))
        await ok(call(`erp/stock/${large.id}/count`, token, count(1, 32000)))
      }
      const copy = { ...shirt, id: randomUUID(), name: 'SCHOOL shirt' }
      await fails(409, call('erp/shop/products', a, copy), /already uses this name/)
      const other = { ...shirt, id: randomUUID(), name: 'Sports shirt' }
      const taken = { ...other, sizes: [size('28', 'shirt-28', 100)] }
      await fails(409, call('erp/shop/products', a, taken), /already uses the code/)
      const twice = { ...other, sizes: [size('S', 'SP-1', 100), size('s', 'SP-2', 100)] }
      await fails(400, call('erp/shop/products', a, twice), /different name/)
      await fails(400, call('erp/shop/products', a, { ...other, sizes: [size('S', 'SP-1', 0)] }))
      // Two sizes swap names and codes, one price goes up, and a size is added.
      const next = {
        ...shirt,
        version: 1,
        sizes: [
          { ...small, size: '30', code: 'SHIRT-30' },
          { ...large, size: '28', code: 'SHIRT-28' },
        ],
      }
      await ok(call('erp/shop/products', b, next))
      await ok(call('erp/shop/products', b, next))
      await fails(409, call('erp/shop/products', b, { ...shirt, version: 1 }))
      await ok(call('erp/shop/products', b, { ...shirt, version: 2 }))
      const extra = { ...shirt, version: 3, sizes: [size('32', 'SHIRT-32', 50000)] }
      await ok(call('erp/shop/products', b, { ...extra, name: 'Half-sleeve shirt' }))
      const items = (await ok(call('erp/stock', b))).items.filter((x) => x.sold)
      assert.deepEqual(
        items.map((x) => x.name).sort(),
        ['28', '30', '32'].map((x) => 'Half-sleeve shirt · ' + x).concat('Maths book'),
      )
      await ok(call('erp/shop/products', b, { ...shirt, version: 4 }))
      const gone = { ...shirt, version: 1, sizes: [{ ...small, active: false }] }
      await fails(409, call('erp/shop/products', a, gone), /remaining School shirt · 28/)
      // They are changed only where they are sold.
      const item = {
        id: small.id,
        code: 'X',
        name: 'Other',
        unit: 'pieces',
        reorderAt: 0,
        active: true,
        version: 1,
      }
      await fails(409, call('erp/stock', a, item), /Uniforms and books/)
      await ok(call('erp/shop', reader))
      await fails(403, call('erp/shop', teacher))
      await fails(403, call('erp/shop/products', reader, other))
      await fails(403, call('erp/shop/sales', reader, sale(schools[0])))
    },
  )

  await t.test('A sale joins the student’s fees and takes the goods out of stock', async () => {
    for (const s of schools) {
      const before = await balances(s.token)
      // The book has not arrived, so nothing at all is saved.
      const early = sale(s)
      await fails(409, call('erp/shop/sales', s.token, early), /Only 0 of Maths book/)
      assert.deepEqual(await balances(s.token), before)
      await ok(call(`erp/stock/${book.sizes[0].id}/count`, s.token, count(3, 15000)))
      await fails(
        409,
        call(
          'erp/shop/sales',
          s.token,
          sale(s, { lines: [{ itemId: small.id, quantity: 1, price: 1 }] }),
        ),
        /price/,
      )
      const line = early.lines[0]
      await fails(400, call('erp/shop/sales', s.token, sale(s, { lines: [line, line] })), /once/)
      await fails(404, call('erp/shop/sales', s.token, sale(s, { studentId: randomUUID() })))
      const command = sale(s)
      const start = await balances(s.token)
      const { id } = await ok(call('erp/shop/sales', s.token, command))
      assert.deepEqual(await ok(call('erp/shop/sales', s.token, command)), { id })
      await fails(409, call('erp/shop/sales', s.token, { ...command, handOver: false }))
      const bill = await ok(call('erp/bills/' + id, s.token))
      assert.equal(bill.amount, 110000)
      assert.equal(bill.outstanding, 110000)
      assert.deepEqual(
        bill.items.map((x) => x.name),
        ['2 × School shirt · 28', '1 × Maths book'],
      )
      assert.deepEqual(
        bill.goods.map((x) => [x.quantity, x.handed]),
        [
          [2, 2],
          [1, 1],
        ],
      )
      const after = await balances(s.token)
      assert.equal(after['4060'] - start['4060'], -110000)
      assert.equal(after['5070'] - start['5070'], 60002 + 15000)
      // It is collected like any other fee.
      const open = await ok(call('erp/open-bills?q=' + s.pupil.admissionNo, s.token))
      assert.ok(open.some((x) => x.id === id && x.outstanding === 110000))
      s.bill = id
      // The same student can buy again on the same day, and pay at once.
      const paid = await ok(
        call(
          'erp/shop/sales',
          s.token,
          sale(s, {
            lines: [{ itemId: small.id, quantity: 1, price: 45000 }],
            payment: { method: 'Cash', reference: '' },
          }),
        ),
      )
      assert.equal((await ok(call('erp/bills/' + paid.id, s.token))).status, 'Paid')
      assert.equal((await balances(s.token))['1000'] - after['1000'], 45000)
    }
    // Two people sell the last shirt at once.
    const last = () =>
      sale(schools[0], { lines: [{ itemId: large.id, quantity: 1, price: 48000 }] })
    const results = await Promise.all([1, 2].map(() => call('erp/shop/sales', a, last())))
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
  })

  await t.test('Goods can be taken back, exchanged for another size, and cancelled', async () => {
    const s = schools[1]
    const path = 'erp/bills/' + s.bill
    const before = await balances(b)
    const [shirts, books] = (await ok(call(path, b))).goods
    const history = await ok(call('erp/stock/' + small.id, b))
    assert.ok(history.every((x) => !x.undoable))
    await fails(409, call(`erp/stock-entries/${history[0].id}/undo`, b, undo()), /student’s bill/)
    await fails(409, call(path + '/cancel', b, undo()), /Take back/)
    const back = (goods, itemId, quantity) => ({ ...undo(), goodsId: goods.id, itemId, quantity })
    const one = back(shirts, small.id, 1)
    await ok(call(path + '/take-back', b, one))
    await ok(call(path + '/take-back', b, one))
    await fails(409, call(path + '/take-back', b, back(shirts, small.id, 2)), /has 1 of/)
    await fails(404, call(path + '/take-back', a, back(shirts, small.id, 1)))
    const give = (goods, itemId, quantity) => ({
      requestId: randomUUID(),
      posted: today,
      lines: [{ goodsId: goods.id, itemId, quantity }],
    })
    await fails(404, call(path + '/hand-over', b, give(shirts, book.sizes[0].id, 1)))
    await fails(409, call(path + '/hand-over', b, give(shirts, large.id, 2)), /Only 1 of School/)
    const swap = give(shirts, large.id, 1)
    await ok(call(path + '/hand-over', b, swap))
    await ok(call(path + '/hand-over', b, swap))
    const waiting = async () => (await ok(call('erp/shop/bills?view=Waiting', b))).bills
    assert.ok(!(await waiting()).some((x) => x.id === s.bill))
    await ok(call(path + '/take-back', b, back(shirts, large.id, 1)))
    assert.ok((await waiting()).some((x) => x.id === s.bill))
    await ok(call(path + '/take-back', b, back(shirts, small.id, 1)))
    await ok(call(path + '/take-back', b, back(books, book.sizes[0].id, 1)))
    await ok(call(path + '/cancel', b, undo()))
    await fails(409, call(path + '/hand-over', b, give(shirts, small.id, 1)), /cancelled/)
    assert.ok(!(await waiting()).some((x) => x.id === s.bill))
    const after = await balances(b)
    assert.equal(after['4060'] - before['4060'], 110000)
    assert.equal(after['5070'] - before['5070'], -(60002 + 15000))
    assert.equal(after['1200'] - before['1200'], -110000)
  })

  await t.test('A fee plan can include uniforms and books once for each student', async () => {
    for (const s of schools) {
      const plan = {
        id: randomUUID(),
        year,
        grade: s.section.grade,
        name: 'Uniform plan',
        items: [
          { name: 'Tuition', account: '4000', amount: 1000000 },
          {
            name: 'Uniform and books',
            account: '4060',
            amount: 110000,
            goods: [
              { productId: shirt.id, quantity: 2 },
              { productId: book.id, quantity: 1 },
            ],
          },
        ],
        instalments: [
          { label: 'Shop part 1', due: today, share: 5000 },
          { label: 'Shop part 2', due: today, share: 5000 },
        ],
      }
      const repeat = { productId: shirt.id, quantity: 1 }
      const withGoods = (goods) => ({
        ...plan,
        id: randomUUID(),
        items: [{ ...plan.items[1], goods }],
      })
      await fails(400, call('erp/fee-plans', s.token, withGoods([repeat, repeat])))
      await fails(
        400,
        call('erp/fee-plans', s.token, withGoods([{ productId: randomUUID(), quantity: 1 }])),
        /still sells/,
      )
      await ok(call('erp/fee-plans', s.token, plan))
      await ok(call('erp/fee-plans', s.token, plan))
      const changed = structuredClone(plan)
      changed.items[1].goods[0].quantity = 3
      await fails(409, call('erp/fee-plans', s.token, changed), /request ID/)
      const issue = (instalment) =>
        call(`erp/fee-plans/${plan.id}/issue`, s.token, {
          requestId: randomUUID(),
          label: 'x',
          posted: today,
          due: today,
          instalment,
        })
      const { students } = await ok(issue(1))
      await ok(issue(2))
      const find = async (label) => {
        const query = new URLSearchParams({ q: s.pupil.admissionNo, status: 'Open' })
        const { bills } = await ok(call('erp/billing?' + query, s.token))
        return bills.find((x) => x.label === label)
      }
      const first = await find('Shop part 1')
      const detail = await ok(call('erp/bills/' + first.id, s.token))
      assert.deepEqual(
        detail.goods.map((x) => [x.name, x.quantity, x.handed, x.itemId]),
        [
          ['Maths book', 1, 0, null],
          ['School shirt', 2, 0, null],
        ].sort((x, y) => (detail.goods[0].name === x[0] ? -1 : 1)),
      )
      // The second instalment pays for the same goods.
      const second = await find('Shop part 2')
      assert.deepEqual((await ok(call('erp/bills/' + second.id, s.token))).goods, [])
      const waiting = await ok(call('erp/shop/bills?view=Waiting&q=Shop+part', s.token))
      assert.equal(waiting.total, students)
      const before = await balances(s.token)
      const goods = detail.goods.find((x) => x.name === 'School shirt')
      await ok(
        call(`erp/bills/${first.id}/hand-over`, s.token, {
          requestId: randomUUID(),
          posted: today,
          lines: [{ goodsId: goods.id, itemId: small.id, quantity: 1 }],
        }),
      )
      const after = await balances(s.token)
      // Handing over moves only the cost. The plan already billed the price.
      assert.equal(after['4060'], before['4060'])
      assert.ok(after['5070'] > before['5070'])
      assert.equal((await product(s.token, shirt.id)).active, true)
    }
  })

  await t.test('Database rules protect sales', async () => {
    const as = (user, statement) =>
      scoped(db, { school: 'maple', user }, (tx) => tx.execute(sql.raw(statement)))
    for (const name of ['sale_products', 'fee_plan_goods', 'fee_bill_goods']) {
      const { rows } = await as('shopreader', `SELECT DISTINCT school_id FROM campus.${name}`)
      assert.deepEqual(rows, [{ school_id: 'maple' }], name)
      assert.equal((await as('shopteacher', `SELECT 1 FROM campus.${name}`)).rowCount, 0, name)
    }
    for (const text of [
      'DELETE FROM campus.fee_bill_goods',
      'UPDATE campus.fee_bill_goods SET quantity=1',
      'UPDATE campus.fee_plan_goods SET quantity=1',
      'UPDATE campus.stock_items SET product_id=NULL',
      'DELETE FROM campus.sale_products',
    ])
      await assert.rejects(as('staff-maple', text), undefined, text)
    const changed = await as('shopreader', 'UPDATE campus.stock_items SET price=1 WHERE price>1')
    assert.equal(changed.rowCount, 0)
  })
  return book
}
