// The agent on a server of CampusWeave. It asks the owner portal for work, installs signed releases and
// says how the server is. It needs Node 24 and Docker, and nothing from the rest of the repository.
//   node agent.mjs setup  --folder /opt/campusweave --site https://school.example.com
//   node agent.mjs join   --folder /opt/campusweave --portal https://campusweave.example.com --code ABCD...
//   node agent.mjs run    --folder /opt/campusweave
//   node agent.mjs status --folder /opt/campusweave
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join as path } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { docker, save } from './docker.mjs'
import { join, portal } from './portal.mjs'
import { readRelease } from './release.mjs'
import { empty, install, tidy } from './update.mjs'

export const agentVersion = '1'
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
    const { current, previous, slot, schema } = store.read()
    const { checks, ...numbers } = await driver.health()
    return {
      agent: agentVersion,
      release: current?.version ?? null,
      previous: previous?.version ?? null,
      slot,
      migration: schema?.migration ?? null,
      oldest: schema?.oldest ?? null,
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
  async function work(job) {
    const steps = []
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
      await install({ driver, store, release, kind: job.kind, step, linger })
    } catch (err) {
      error = String(err.message).split('\n')[0].slice(0, 200)
      steps.push({ at: new Date().toISOString(), text: 'Stopped' })
    }
    const progress = { status: error ? 'Failed' : 'Done', steps, error }
    outcome.write({ job: job.id, progress })
    await tell(outcome.read())
  }
  return {
    report,
    async turn() {
      if (outcome.read()) return tell(outcome.read())
      const now = await report()
      const job = await owner.ask(now)
      if (job) return work(job)
      await tidy({ driver, store })
      const copied = now.backupAt ? Date.parse(now.backupAt) : 0
      if (now.release && Date.now() - copied > day) await driver.backup()
    },
  }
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
      if (!v.site)
        stop('--site: give the address of the school, such as https://school.example.com')
      await driver.setup({ site: v.site, http: v.http, https: v.https })
      return console.log(
        `Ready. Check ${at('app.env')} and put release.pub in ${folder}. Then join.`,
      )
    case 'join': {
      if (!existsSync(at('release.pub')))
        stop(`Put the public release key in ${at('release.pub')} first.`)
      const url = new URL(v.portal ?? stop('--portal: give the address of the owner portal.'))
      if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1')
        stop('The portal must use https.')
      const code = (v.code ?? '').replace(/[\s-]/g, '').toUpperCase()
      const identity = await join(url.origin + '/api', code)
      save(at('identity.json'), JSON.stringify(identity))
      return console.log(`This server is now ${identity.name}. Start the agent with: run`)
    }
    case 'status':
      return console.log(JSON.stringify(fileStore(at('state.json')).read(), null, 2))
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
      return
    }
    default:
      stop('Expected setup, join, run or status. See docs/fleet.md.')
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
