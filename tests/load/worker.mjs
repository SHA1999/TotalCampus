// Times how fast the worker gets one notice from each school to its families. See docs/load-tests.md.
// It needs a running API and worker, and the schools of tests/load/data.mjs.
//   node tests/load/worker.mjs [--schools 1] [--answer 500] [--most 90]
// No email leaves: without an email service the worker skips each one, after the same database work.
// So the time that a real service takes to answer (--answer, in milliseconds) is added at the end.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import pg from 'pg'
import { caller } from '../../tools/learning-demo.mjs'

const { values } = parseArgs({
  options: {
    schools: { type: 'string', default: '1' },
    answer: { type: 'string', default: '500' },
    most: { type: 'string', default: '90' },
  },
})
if (!process.env.TC_HOME) throw Error('Set TC_HOME to the folder that tests/load/data.mjs filled.')
const home = resolve(process.env.TC_HOME)
const read = (name) => readFileSync(join(home, name), 'utf8').trim()
const { today, schools: all } = JSON.parse(read('load.json'))
const schools = all.slice(0, Number(values.schools))
const call = caller('http://127.0.0.1:' + (process.env.TC_API_PORT || 4010))
async function send(path, token, body) {
  const { status, data } = await call(path, token, body)
  if (status >= 400) throw Error(`${path}: ${status} ${JSON.stringify(data)}`)
  return data
}
const db = new pg.Client({
  ...{ host: '127.0.0.1', port: Number(read('port')), database: 'postgres' },
  ...{ user: 'tc_owner', password: read('owner.key') },
})
await db.connect()

for (const { admin } of schools) {
  const { templates } = await send('erp/notifications', admin)
  const email = templates.find((x) => x.event === 'Notice' && x.channel === 'Email')
  if (!email.enabled)
    await send('erp/notifications/templates', admin, {
      ...{ event: 'Notice', channel: 'Email', enabled: true, version: email.version },
      ...{ subject: email.subject, body: email.body, providerTemplate: '' },
    })
}
const waiting = await db.query(`SELECT (SELECT count(*) FROM campus.notification_events
   WHERE processed IS NULL AND due<=campus.school_day())::int AS events,
  (SELECT count(*) FROM campus.notifications WHERE status='Queued')::int AS messages`)
if (waiting.rows[0].events || waiting.rows[0].messages)
  throw Error('The worker still has earlier work: ' + JSON.stringify(waiting.rows[0]))
const notices = schools.map(({ admin }) => ({ id: randomUUID(), admin }))
const began = Date.now()
await Promise.all(
  notices.map(({ id, admin }) =>
    send('erp/notices', admin, {
      ...{ id, title: 'School closes early', body: 'Please collect your child at noon.' },
      ...{ audience: 'Families', grade: null, starts: today, ends: null, active: true, version: 0 },
    }),
  ),
)
const passed = () => (Date.now() - began) / 1000
const look = async () =>
  (
    await db.query(
      `SELECT count(DISTINCT e.id) FILTER (WHERE e.processed IS NOT NULL)::int AS notices,
        count(*) FILTER (WHERE n.channel='In-app')::int AS inbox,
        count(*) FILTER (WHERE n.channel='Email')::int AS emails,
        count(*) FILTER (WHERE n.channel='Email' AND n.status NOT IN ('Queued','Sending'))::int AS done
       FROM campus.notification_events e
       LEFT JOIN campus.notifications n ON (n.school_id,n.event_id)=(e.school_id,e.id)
       WHERE e.event='Notice' AND e.source LIKE ANY($1)`,
      [notices.map((x) => `%${x.id}%`)],
    )
  ).rows[0]
let state
let inbox = 0
do {
  await new Promise((done) => setTimeout(done, 200))
  state = await look()
  if (!inbox && state.notices === schools.length) inbox = passed()
} while ((!inbox || state.done < state.emails) && passed() < Number(values.most))
const time = passed()
await db.end()

const minutes = (x) => (x < 120 ? Math.round(x) + ' s' : Math.round(x / 60) + ' minutes')
console.log(`One notice from ${schools.length} school(s)`)
console.log(
  `  in the app   ${state.inbox} families ${inbox ? 'after ' + inbox.toFixed(1) + ' s' : 'not yet'}`,
)
console.log(`  emails       ${state.done} of ${state.emails} handled in ${minutes(time)}`)
if (state.done) {
  // The worker sends one at a time, whatever the school, so the answers add up.
  const whole = (time / state.done) * state.emails + (state.emails * Number(values.answer)) / 1000
  console.log(
    `  with a service that answers in ${values.answer} ms: about ${minutes(whole)} for all`,
  )
}
if (!inbox) process.exitCode = 1
