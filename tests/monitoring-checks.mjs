import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'

// The numbers of the schools that the worker gives to the dashboards. See docs/monitoring.md.
export async function monitoringTests({ t, call, a, b, api, worker, sql }) {
  const { countDatabase, countSchools } = await import('../packages/domain/dist/index.js')
  const home = process.env.TC_HOME
  const owner = new pg.Client({
    host: '127.0.0.1',
    port: Number(readFileSync(join(home, 'port'), 'utf8')),
    database: 'postgres',
    user: 'tc_owner',
    password: readFileSync(join(home, 'owner.key'), 'utf8').trim(),
  })
  await owner.connect()
  const numbers = async (school) => (await countSchools(worker)).find((x) => x.school === school)

  await t.test(
    'The numbers of the schools are totals, and only the worker reads them',
    async () => {
      for (const token of [a, b]) assert.equal((await call('workspace', token)).status, 200)
      const rows = await countSchools(worker)
      assert.ok(!rows.some((x) => x.school === 'platform'))
      for (const { school, ...rest } of rows) {
        assert.match(school, /^[a-z0-9-]+$/)
        for (const [name, value] of Object.entries(rest))
          assert.ok(value === null || typeof value === 'number', name)
      }
      const maple = await numbers('maple')
      assert.ok(maple.staffActive >= 1)
      assert.ok(maple.familiesActive >= 1)
      assert.ok(Math.abs(maple.lastUsed - Date.now() / 1000) < 300)
      await assert.rejects(
        api.execute(sql`SELECT * FROM campus.school_numbers()`),
        (err) => err.cause?.code === '42501',
      )
      const database = await countDatabase(worker)
      assert.ok(database.connections >= 1 && database.connections < database.mostConnections)
      assert.ok(database.bytes > 1e6)
    },
  )

  await t.test('A message counts as waiting when it is due, for its own school only', async () => {
    await owner.query('BEGIN')
    try {
      const before = { maple: await numbers('maple'), cedar: await numbers('cedar') }
      const add = (purpose, status, due) =>
        owner.query(
          `INSERT INTO campus.lead_messages(school_id,lead_id,key,purpose,channel,destination,subject,body,status,send_after)
           SELECT 'maple',id,gen_random_uuid()::text,$1,'Email','x@example.com','Test','Test',$2,now()+$3::interval
           FROM campus.enquiries WHERE school_id='maple' ORDER BY id LIMIT 1`,
          [purpose, status, due],
        )
      const { rows } = await owner.query(
        `SELECT DISTINCT purpose FROM campus.lead_messages WHERE purpose NOT IN ('Reminder','Review request') LIMIT 1`,
      )
      const purpose = rows[0].purpose
      await add(purpose, 'Queued', '-2 hours')
      await add(purpose, 'Queued', '1 hour')
      // Waits for the sending hours of the school.
      await add('Reminder', 'Queued', '-2 hours')
      await add(purpose, 'Failed', '-2 hours')
      await owner.query('COMMIT')
      const maple = await numbers('maple')
      assert.equal(maple.messagesWaiting, before.maple.messagesWaiting + 1)
      assert.equal(maple.messagesFailed, before.maple.messagesFailed + 1)
      assert.ok(maple.oldestWaiting >= 7199)
      const cedar = await numbers('cedar')
      assert.equal(cedar.messagesWaiting, before.cedar.messagesWaiting)
    } finally {
      await owner.query('ROLLBACK')
      await owner.query(
        `DELETE FROM campus.lead_messages WHERE destination='x@example.com' AND body='Test'`,
      )
    }
  })
  await owner.end()
}
