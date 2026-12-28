// Starts Expo so that Expo Go on an Android phone or iPhone uses the deployed server, not the demo.
// The phone calls the server itself over https. Only the app's screens come from this computer.
// Name the server in TC_APP_SERVER, or once in .local/live-server.txt, which stays out of Git.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const file = new URL('../../.local/live-server.txt', import.meta.url)
const server =
  process.env.TC_APP_SERVER || (existsSync(file) ? readFileSync(file, 'utf8').trim() : '')
if (!/^https:\/\/[^/\s]+$/.test(server)) {
  console.error(
    'Put the https address of the server, without a path, in TC_APP_SERVER or .local/live-server.txt.',
  )
  process.exit(1)
}
const answer = await fetch(server + '/api/public/app', { signal: AbortSignal.timeout(10_000) })
  .then((r) => (r.ok ? r.json() : undefined))
  .catch(() => undefined)
console.log(
  answer
    ? 'The app will use ' + server
    : server +
        ' does not answer now. Is the server switched on? The app opens, but cannot find a school yet.',
)
// The same settings as a store build, so nothing for testers shows.
const { status } = spawnSync('pnpm start --lan --go', {
  shell: true,
  stdio: 'inherit',
  env: { ...process.env, TC_APP_SERVER: server, TC_APP_RELEASE: '1', TC_APP_WIFI: '' },
})
process.exitCode = status ?? 1
