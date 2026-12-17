import { connection } from '@campus/database'
import { processEvents } from '@campus/domain'
const db = connection('worker')
let stopping = false
process.once('SIGINT', () => {
  stopping = true
})
process.once('SIGTERM', () => {
  stopping = true
})
async function main() {
  console.log('Processing local activity events')
  while (!stopping) {
    try {
      await processEvents(db)
    } catch (e) {
      console.error(
        'Activity processing failed. Retrying.',
        e instanceof Error ? e.name : 'worker error',
      )
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  await db.$client.end()
}
void main()
