// Runs k6 load tests one after another against the copy in TC_HOME, and watches the computer meanwhile.
//   pnpm test:load <name> [<name>...] [-e SECONDS=60] [-e MOST=300] [-e SCALE=0.5]
import { spawn } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join, resolve } from 'node:path'
import pg from 'pg'

const args = process.argv.slice(2)
const settings = args.flatMap((x, i) => (args[i - 1] === '-e' ? ['-e', x] : []))
const names = args.filter((x, i) => !x.startsWith('-') && args[i - 1] !== '-e')
if (!process.env.TC_HOME) throw Error('Set TC_HOME to the folder that tests/load/data.mjs filled.')
const home = resolve(process.env.TC_HOME)
const read = (name) => readFileSync(join(home, name), 'utf8').trim()
// Loopback only, so a run cannot reach any other database than the copy's own.
const db = new pg.Client({
  ...{ host: '127.0.0.1', port: Number(read('port')), database: 'postgres' },
  ...{ user: 'tc_owner', password: read('owner.key') },
})
await db.connect()

// Processor time by program, from Linux. Other systems show no numbers here.
const kinds = [
  ['API', /apps\/api\/dist/],
  ['worker', /apps\/worker\/dist/],
  ['k6', /^k6/],
  ['database', /^postgres|postgres -D|\/postgres/],
]
// Seconds of processor time and memory of each program that runs now. Connections of the database come
// and go, so each one counts for as long as it was seen.
function running() {
  const list = []
  try {
    for (const pid of readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
      try {
        const line = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ')
        const kind = kinds.find(([, pattern]) => pattern.test(line))?.[0]
        if (!kind || /^(\/bin\/|su|bash|sh)\b/.test(line)) continue
        const stat = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ')
        const time = (Number(stat[11]) + Number(stat[12])) / 100
        list.push({ pid, kind, time, mb: (Number(stat[21]) * 4096) / 1024 / 1024 })
      } catch {
        // It ended in between.
      }
    }
  } catch {
    // Not Linux.
  }
  return list
}

let failed = false
for (const name of names.length ? names : ['smoke']) {
  const first = new Map(running().map((x) => [x.pid, x.time]))
  const last = new Map()
  const peak = {}
  const look = () => {
    const now = {}
    for (const { pid, kind, time, mb } of running()) {
      last.set(pid, { kind, time: time - (first.get(pid) ?? 0) })
      now[kind] = (now[kind] ?? 0) + mb
    }
    for (const kind in now) peak[kind] = Math.max(peak[kind] ?? 0, now[kind])
  }
  const began = Date.now()
  const busy = []
  const timer = setInterval(async () => {
    look()
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename='campus_api' AND state<>'idle'`,
    )
    busy.push(rows[0].n)
  }, 1000)
  const api = 'http://127.0.0.1:' + (process.env.TC_API_PORT || 4010)
  const code = await new Promise((done, fail) =>
    spawn(
      'k6',
      [
        'run',
        '-q',
        '--no-usage-report',
        '-e',
        'TC_HOME=' + home,
        '-e',
        'API=' + api,
        '-e',
        'TEST=' + name,
        '-e',
        'FROM=' + Math.floor(Math.random() * 1e6),
      ]
        .concat(settings)
        .concat('tests/load/load.ts'),
      { stdio: 'inherit', env: { ...process.env, HTTP_PROXY: '', HTTPS_PROXY: '' } },
    )
      .on('error', fail)
      .on('exit', done),
  )
  clearInterval(timer)
  if (code) failed = true
  const seconds = (Date.now() - began) / 1000
  look()
  const spent = {}
  for (const { kind, time } of last.values()) spent[kind] = (spent[kind] ?? 0) + time
  // Each database process counts the shared memory again, so its total would mislead.
  const share = Object.keys(spent).map(
    (kind) =>
      `${kind} ${(spent[kind] / seconds).toFixed(1)} cores` +
      (kind === 'database' ? '' : `, ${Math.round(peak[kind])} MB`),
  )
  busy.sort((a, b) => a - b)
  console.log(`  processor    ${share.join(' · ')} (of ${availableParallelism()} cores)`)
  console.log(
    `  connections  ${busy[busy.length >> 1] ?? 0} busy in the middle, ${busy.at(-1) ?? 0} at most\n`,
  )
}
await db.end()
process.exitCode = failed ? 1 : 0
