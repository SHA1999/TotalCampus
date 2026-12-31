// Runs one slot: the API and the web apps that TC_APPS names. If one of them stops, all stop, and Docker starts the slot again.
import { spawn } from 'node:child_process'
import { openZones, webPort, zones } from '../../../packages/workspace/zones.mjs'

const next = (app, port, host = '127.0.0.1') => [
  'apps/' + app,
  ['node_modules/next/dist/bin/next', 'start', '-H', host, '-p', String(port)],
]
const parts = [
  ['.', ['apps/api/dist/index.js']],
  // Only the shell is reached from outside this container.
  next('web', webPort, '0.0.0.0'),
  ...openZones().map((app) => next(app, zones[app].port)),
]
const children = parts.map(([cwd, args]) =>
  spawn(process.execPath, args, { cwd, stdio: 'inherit' }),
)
let ending = false
const end = (code) => {
  if (ending) return
  ending = true
  process.exitCode = code
  for (const child of children) child.kill('SIGTERM')
}
for (const child of children) child.on('exit', () => end(1))
process.on('SIGTERM', () => end(0)).on('SIGINT', () => end(0))
