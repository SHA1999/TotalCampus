// Run inside a slot before anyone is sent to it: is this the right build, and does every part answer?
import { openZones, webPort, zones } from '../../../packages/workspace/zones.mjs'

const expected = process.argv[2]
const fail = (message) => {
  console.error(message)
  process.exit(1)
}
if (process.env.TC_RELEASE !== expected) fail(`This is ${process.env.TC_RELEASE}, not ${expected}.`)
const look = async (address, status) => {
  const answer = await fetch('http://127.0.0.1:' + address, {
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  }).catch(() => undefined)
  if (answer?.status !== status) fail(`${address} answered ${answer?.status ?? 'nothing'}.`)
}
await Promise.all([
  look(webPort + '/api/health', 200),
  // Only the database knows that no school has this code.
  look(webPort + '/api/public/schools/ZZZZZZZZZZ', 404),
  look(webPort + '/m', 200),
  look(webPort + '/signed-out', 200),
  ...openZones().map((app) => look(zones[app].port + '/signed-out', 200)),
])
