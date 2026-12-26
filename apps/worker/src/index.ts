import { connection, listen } from '@campus/database'
import {
  checkMailboxes,
  connectStorage,
  drawRoads,
  learnRoads,
  moveCases,
  processEvents,
  sendPhoneAlerts,
} from '@campus/domain'
const db = connection('worker')
// Workflow jobs act as each school's automation member through the API role, so row security applies.
const api = connection('api')
let stopping = false
// The loops that wait for work, by the kind of work that wakes them.
const waiting = new Map<() => void, string>()
const wake = (what?: string) => {
  for (const [go, kind] of waiting) if (!what || kind === what) go()
}
const stop = () => {
  stopping = true
  wake()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

// Works at once when the database announces this kind of work, and looks by itself every second.
// After work that answers true, more is waiting and it does not rest.
async function repeat(kind: string, work: () => Promise<unknown>, problem: string) {
  let called = false
  let go = () => {}
  waiting.set(() => {
    called = true
    go()
  }, kind)
  while (!stopping) {
    called = false
    let failed = false
    try {
      if ((await work()) === true) called = true
    } catch (e) {
      failed = true
      console.error(problem, e instanceof Error ? e.name : 'worker error')
    }
    // After a failure it always waits, so a lasting fault cannot keep the worker busy.
    if (called && !failed) continue
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 1000)
      if (!failed)
        go = () => {
          clearTimeout(timer)
          resolve()
        }
    })
    go = () => {}
  }
}
async function main() {
  await connectStorage()
  const deaf = listen('worker', 'campus_work', wake)
  console.log('Processing local activity events')
  await Promise.all([
    // Someone may be watching a case, so its next step does not wait for messages to be sent.
    repeat('workflows', () => moveCases(db, api), 'Case processing failed. Retrying.'),
    repeat(
      'messages',
      async () => {
        const more = await processEvents(db, api, false)
        await learnRoads(db)
        await drawRoads(db)
        return more
      },
      'Activity processing failed. Retrying.',
    ),
    // Reading mail can be slow, so nothing else waits for it.
    repeat('mail', () => checkMailboxes(db, api), 'Mailbox checks failed. Retrying.'),
    // A bus does not wait for slow emails.
    repeat('messages', () => sendPhoneAlerts(db), 'Phone alerts failed. Retrying.'),
  ])
  await deaf()
  await db.$client.end()
  await api.$client.end()
}
main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
