import { connection } from '@campus/database'
import {
  connectStorage,
  drawRoads,
  learnRoads,
  processEvents,
  sendPhoneAlerts,
} from '@campus/domain'
const db = connection('worker')
// Workflow jobs act as each school's automation member through the API role, so row security applies.
const api = connection('api')
let stopping = false
process.once('SIGINT', () => {
  stopping = true
})
process.once('SIGTERM', () => {
  stopping = true
})
async function repeat(work: () => Promise<unknown>, problem: string) {
  while (!stopping) {
    try {
      await work()
    } catch (e) {
      console.error(problem, e instanceof Error ? e.name : 'worker error')
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}
async function main() {
  await connectStorage()
  console.log('Processing local activity events')
  await Promise.all([
    repeat(async () => {
      await processEvents(db, api)
      await learnRoads(db)
      await drawRoads(db)
    }, 'Activity processing failed. Retrying.'),
    // A bus does not wait for slow emails.
    repeat(() => sendPhoneAlerts(db), 'Phone alerts failed. Retrying.'),
  ])
  await db.$client.end()
  await api.$client.end()
}
main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
