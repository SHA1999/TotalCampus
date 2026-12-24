import { connection } from '@campus/database'
import { connectStorage, drawRoads, learnRoads, processEvents } from '@campus/domain'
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
async function main() {
  await connectStorage()
  console.log('Processing local activity events')
  while (!stopping) {
    try {
      await processEvents(db, api)
      await learnRoads(db)
      await drawRoads(db)
    } catch (e) {
      console.error(
        'Activity processing failed. Retrying.',
        e instanceof Error ? e.name : 'worker error',
      )
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  await db.$client.end()
  await api.$client.end()
}
main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
