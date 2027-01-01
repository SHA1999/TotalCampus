// The agent on a server of CampusWeave. It asks the owner portal for work, installs signed releases and
// says how the server is. It needs Node 24 and Docker, and nothing from the rest of the repository.
//   node agent.mjs setup  --folder /opt/campusweave --site https://school.example.com
//   node agent.mjs join   --folder /opt/campusweave --portal https://campusweave.example.com --code ABCD...
//   node agent.mjs run    --folder /opt/campusweave
//   node agent.mjs status --folder /opt/campusweave
//   node agent.mjs restore --folder /opt/campusweave [--time 2026-12-31T10:30:00+05:30] [--replace]
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join as path } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { docker, save } from './docker.mjs'
import { join, portal } from './portal.mjs'
import { readRelease } from './release.mjs'
import { earlier, empty, install, tidy } from './update.mjs'

export const agentVersion = '6'
const day = 86400000

export const fileStore = (file) => ({
  read: () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : empty),
  write: (state) => save(file, JSON.stringify(state, null, 2)),
})
export const memoryStore = (state = empty) => ({
  read: () => state,
  write: (next) => (state = next),
})

// `outcome` keeps the end of a job that the portal has not heard yet, so it is never done twice.
export function createAgent({ driver, store, outcome, owner, releaseKey, linger }) {
  const report = async () => {
    const state = store.read()
    const { current, slot, schema, apps } = state
    const kept = earlier(state).map((r) => r.version)
    const { checks, ...numbers } = await driver.health()
    return {
      agent: agentVersion,
      release: current?.version ?? null,
      previous: kept[0] ?? null,
      kept,
      slot,
      migration: schema?.migration ?? null,
      oldest: schema?.oldest ?? null,
      apps: current ? (apps ?? null) : null,
      // A server that has no release yet is fine as it is.
      healthy: !current || checks.every((c) => c.ok),
      checks: current ? checks : [],
      ...numbers,
    }
  }
  const tell = async (end) => {
    await owner.tell(end.job, { ...end.progress, report: await report() })
    outcome.write(null)
  }
  async function work(job, apps) {
    const steps = []
    let account = null
    const step = async (text) => {
      steps.push({ at: new Date().toISOString(), text })
      const progress = { status: 'Running', steps, error: '', report: await report() }
      // The portal may be away for a moment, for example because it is being updated itself.
      await owner.tell(job.id, progress).catch((err) => console.error(err.message))
    }
    let error = ''
    try {
      const release = readRelease(job, releaseKey)
      if (release.version !== job.release) throw Error('The portal sent another release.')
      const { kind, registry } = job
      // The bucket and the key of a new server. It keeps them, and the portal forgets the key afterwards.
      if (job.files) await driver.files(job.files)
      await install({ driver, store, release, kind, step, linger, apps, registry })
      if (job.school) {
        await step(`Adding ${job.school.name} and its first administrator`)
        account = await driver.school(job.school)
      }
    } catch (err) {
      error = String(err.message).split('\n')[0].slice(0, 200)
      steps.push({ at: new Date().toISOString(), text: 'Stopped' })
    }
    const progress = { status: error ? 'Failed' : 'Done', steps, error, account }
    outcome.write({ job: job.id, progress })
    await tell(outcome.read())
  }
  // The owner chose other apps for the school. The same release starts with them beside the open one. If that
  // fails, the school keeps what it has, the portal goes on showing the difference, and it is tried again.
  let waitUntil = 0
  let copyFrom = 0
  async function change(apps) {
    const state = store.read()
    const list = (x) => [...(x ?? [])].sort().join()
    if (!state.current || !apps || list(apps) === list(state.apps) || Date.now() < waitUntil) return
    const step = async (text) => console.log(text)
    try {
      await install({ driver, store, release: state.current, kind: 'Update', step, linger, apps })
    } catch (err) {
      waitUntil = Date.now() + 900000
      throw err
    }
    return true
  }
  return {
    report,
    async turn() {
      if (outcome.read()) return tell(outcome.read())
      const now = await report()
      const { job, apps, backup } = await owner.ask(now)
      if (job) return work(job, apps)
      if (backup && store.read().current) await driver.keep(backup)
      if (await change(apps)) return owner.ask(await report())
      await tidy({ driver, store })
      // Goes on by itself. A large copy must not keep the agent from answering.
      void driver.tend()
      const copied = now.backupAt ? Date.parse(now.backupAt) : 0
      if (now.release && Date.now() - copied > day && Date.now() > copyFrom) {
        // A copy that failed waits a while, so that it does not keep the database busy all day.
        copyFrom = Date.now() + 900000
        await driver.backup()
      }
    },
  }
}

// Goes back to a moment, or to the newest copy on a new machine. The copy is rebuilt and read in full before
// anything here changes.
export async function restore({ driver, store, step, time, recovery, from, replace }) {
  const { current, slot, apps } = store.read()
  if (!current) throw Error('Install a release on this server first.')
  await step('Rebuilding the copy beside the database')
  const found = await driver.rehearse({ time, recovery, from })
  await step(
    `The copy is complete. Its last change is from ${found.until}, with ${found.schools} school(s)`,
  )
  if (!replace) {
    await driver.forget(found)
    await step('Nothing was changed. Run this again with --replace to put it in place')
    return found
  }
  await driver.replace(found, step)
  await step('Opening the school')
  // The copy may be older than this release.
  await driver.migrate(current, apps)
  await driver.signIn(current, apps)
  await driver.start(slot, current, apps)
  await driver.check(slot, current)
  await driver.route(store.read())
  await driver.verify(current)
  await driver.work(current, apps)
  await step('The school is open again')
  return found
}

async function main() {
  const text = { type: 'string' }
  const { positionals, values: v } = parseArgs({
    allowPositionals: true,
    options: {
      folder: text,
      portal: text,
      code: text,
      site: text,
      status: text,
      project: text,
      http: text,
      https: text,
      // For a restore: the moment to go back to, the file with the store if the portal is lost, and which copies.
      time: text,
      recovery: text,
      from: text,
      // Without it a restore only shows what it would bring back.
      replace: { type: 'boolean' },
      // The demo sign-in, for trying things out.
      practice: { type: 'boolean' },
      // For a school whose server cannot be reached from the internet. Its devices must trust `home/ca.pem`.
      'private-certificate': { type: 'boolean' },
    },
  })
  const folder = v.folder ?? '/opt/campusweave'
  const at = (name) => path(folder, name)
  const driver = docker({ folder, status: Number(v.status ?? 8091), project: v.project })
  const stop = (message) => {
    console.error(message)
    process.exit(1)
  }
  switch (positionals[0]) {
    case 'setup':
      if (!URL.canParse(v.site))
        stop('--site: give the address of the school, such as https://school.example.com')
      if (!v.practice && !v.site.startsWith('https://'))
        stop('--site: a real school needs an address that starts with https://.')
      await driver.setup({
        site: v.site,
        http: v.http,
        https: v.https,
        practice: v.practice,
        privateCertificate: v['private-certificate'],
      })
      return console.log(`Ready. Put release.pub in ${folder}, then join.`)
    case 'join': {
      if (!existsSync(at('release.pub')))
        stop(`Put the public release key in ${at('release.pub')} first.`)
      const url = new URL(v.portal ?? stop('--portal: give the address of the owner portal.'))
      if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1')
        stop('The portal must use https.')
      const code = (v.code ?? process.env.CAMPUS_CODE ?? '').replace(/[\s-]/g, '').toUpperCase()
      const identity = await join(url.origin + '/api', code)
      save(at('identity.json'), JSON.stringify(identity))
      return console.log(`This server is now ${identity.name}. Start the agent with: run`)
    }
    case 'status':
      return console.log(JSON.stringify(fileStore(at('state.json')).read(), null, 2))
    case 'restore': {
      const time = v.time && new Date(v.time)
      if (time && (isNaN(time) || !/(Z|[+-]\d\d:?\d\d)$/.test(v.time)))
        stop('--time: give the moment with its time zone, such as 2026-12-31T10:30:00+05:30.')
      const service = (what) =>
        promisify(execFile)('systemctl', [what, 'campusweave-agent']).catch(() => {})
      // One at a time. The agent would otherwise start its own work in the middle.
      await service('stop')
      try {
        await restore({
          driver,
          store: fileStore(at('state.json')),
          step: async (text) => console.log('== ' + text),
          time: time?.toISOString(),
          recovery: v.recovery && JSON.parse(readFileSync(v.recovery, 'utf8')),
          from: v.from,
          replace: v.replace,
        })
      } finally {
        await service('start')
      }
      return
    }
    case 'run': {
      if (!existsSync(at('identity.json'))) stop('Join the portal first.')
      const agent = createAgent({
        driver,
        store: fileStore(at('state.json')),
        outcome: {
          read: () =>
            existsSync(at('outcome.json'))
              ? JSON.parse(readFileSync(at('outcome.json'), 'utf8'))
              : null,
          write: (end) =>
            end
              ? save(at('outcome.json'), JSON.stringify(end))
              : rmSync(at('outcome.json'), { force: true }),
        },
        owner: portal(JSON.parse(readFileSync(at('identity.json'), 'utf8'))),
        releaseKey: readFileSync(at('release.pub'), 'utf8'),
      })
      let running = true
      const end = () => (running = false)
      process.once('SIGINT', end).once('SIGTERM', end)
      while (running) {
        await agent.turn().catch((err) => console.error(new Date().toISOString(), err.message))
        // Not all servers at the same moment.
        for (let i = 0; running && i < 20 + Math.random() * 10; i++) await wait(1000)
      }
      // A copy that is under way starts again later. It must not hold up a restart of the machine.
      process.exit(0)
    }
    default:
      stop('Expected setup, join, run, status or restore. See docs/fleet.md.')
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
