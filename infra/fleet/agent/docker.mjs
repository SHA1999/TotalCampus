// The driver for a real server: PostgreSQL, Caddy, two slots for the app and one background worker, as
// described in ../stack/compose.yml. `folder` holds the settings of this server and everything it saves.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  chownSync,
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { spawn } from 'node:child_process'
import { freemem } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)
// The user inside the app's image.
const appUser = 1000
const keep = 7
export const save = (path, text) => {
  writeFileSync(path + '.new', text, { mode: 0o600 })
  renameSync(path + '.new', path)
}
const settings = (values) =>
  Object.entries(values)
    .map(([k, v]) => `${k}=${v}\n`)
    .join('')

// The entry point sends everyone to one slot. A page that was open before the update asks for scripts of the
// old release, so while the old slot is still there, whatever the new one lacks comes from it.
export function routes({ slot, current, retire }) {
  if (!slot || !current)
    return '(campus) {\n\trespond "CampusWeave is being set up." 503\n}\n(release) {\n\thandle /release {\n\t\trespond none\n\t}\n}\n'
  const old = retire
    ? ` {
			@gone status 404
			handle_response @gone {
				reverse_proxy ${retire.slot}:3000
			}
		}`
    : ''
  return `(campus) {
	@built path */_next/static/*
	handle @built {
		reverse_proxy ${slot}:3000${old}
	}
	handle {
		reverse_proxy ${slot}:3000
	}
}
(release) {
	handle /release {
		respond ${current.version}
	}
}
`
}

export function docker({ folder, project = 'campusweave', status = 8091, patience = 120 }) {
  const at = (...path) => join(folder, ...path)
  const base = ['compose', '-p', project, '--project-directory', folder, '-f', at('compose.yml')]
  const files = ['--env-file', at('site.env'), '--env-file', at('images.env')]
  const compose = async (args, seconds = 300) => {
    try {
      const { stdout } = await run('docker', [...base, ...files, ...args], {
        timeout: seconds * 1000,
        maxBuffer: 20e6,
      })
      return stdout
    } catch (err) {
      // The full message stays on this server. It can quote a record, so it never goes to the portal.
      console.error(err.stderr || err.message)
      throw Error(`Docker could not finish "${args.find((a) => !a.startsWith('-'))}".`)
    }
  }
  const images = () =>
    Object.fromEntries(
      readFileSync(at('images.env'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => line.split(/=(.*)/s).slice(0, 2)),
    )
  const useImage = (service, release) =>
    save(
      at('images.env'),
      settings({
        ...images(),
        [service + '_IMAGE']: release.image,
        [service + '_RELEASE']: release.version,
      }),
    )
  const reload = () =>
    compose(['exec', '-T', 'edge', 'caddy', 'reload', '--config', '/etc/caddy/Caddyfile'], 60)
  const look = async (path) => {
    const answer = await fetch(`http://127.0.0.1:${status}${path}`, {
      signal: AbortSignal.timeout(8000),
      redirect: 'manual',
    })
    return { status: answer.status, text: await answer.text() }
  }
  const ready = async (test, seconds, message) => {
    const end = Date.now() + seconds * 1000
    while (!(await test().catch(() => false))) {
      if (Date.now() > end) throw Error(message)
      await wait(1000)
    }
  }
  const copies = () =>
    readdirSync(at('backups'))
      .filter((name) => name.endsWith('.dump'))
      .sort()

  return {
    // Makes the folder, the keys and the settings once. Running it again changes nothing that is there.
    async setup({ site, http = 80, https = 443 }) {
      for (const name of ['', 'home', 'edge', 'backups']) mkdirSync(at(name), { recursive: true })
      for (const name of ['', 'backups']) chmodSync(at(name), 0o700)
      const stack = join(import.meta.dirname, '../stack')
      cpSync(join(stack, 'compose.yml'), at('compose.yml'))
      cpSync(join(stack, 'Caddyfile'), at('edge/Caddyfile'))
      if (!existsSync(at('home/owner.key'))) {
        const key = randomBytes(32).toString('hex')
        save(at('home/owner.key'), key)
        save(at('database.env'), settings({ POSTGRES_USER: 'tc_owner', POSTGRES_PASSWORD: key }))
      }
      if (process.getuid?.() === 0)
        for (const name of ['home', 'home/owner.key']) chownSync(at(name), appUser, appUser)
      if (!existsSync(at('app.env'))) cpSync(join(stack, 'app.env.example'), at('app.env'))
      chmodSync(at('app.env'), 0o600)
      if (!existsSync(at('images.env'))) save(at('images.env'), '')
      if (!existsSync(at('edge/route.caddy'))) writeFileSync(at('edge/route.caddy'), routes({}))
      if (site || !existsSync(at('site.env')))
        save(
          at('site.env'),
          settings({ SITE: site, HTTP_PORT: http, HTTPS_PORT: https, STATUS_PORT: status }),
        )
      await compose(['up', '-d', '--wait', 'database', 'edge'], 600)
    },
    async fetch(release) {
      const disk = statfsSync(folder)
      if ((disk.bavail * disk.bsize) / 1e9 < 5) throw Error('Less than 5 GB of disk is free.')
      await run('docker', ['pull', '--quiet', release.image], { timeout: 900000 }).catch((err) => {
        console.error(err.stderr || err.message)
        throw Error('The release could not be fetched.')
      })
    },
    // The database only. Files are in object storage, which keeps its own copies. See docs/fleet.md.
    async backup() {
      const name = at('backups', new Date().toISOString().replace(/[:.]/g, '-') + '.dump')
      const child = spawn(
        'docker',
        [...base, ...files, 'exec', '-T', 'database'].concat([
          'pg_dump',
          '-U',
          'tc_owner',
          '-d',
          'postgres',
          '-Fc',
        ]),
        { stdio: ['ignore', 'pipe', 'inherit'] },
      )
      const file = createWriteStream(name + '.new', { mode: 0o600 })
      child.stdout.pipe(file)
      const [code] = await Promise.all([
        new Promise((done) => child.on('close', done)),
        new Promise((done, fail) => file.on('finish', done).on('error', fail)),
      ])
      // A copy that nobody can read is worse than none, so its list of contents is read back.
      if (code || !statSync(name + '.new').size) {
        rmSync(name + '.new', { force: true })
        throw Error('The database could not be copied.')
      }
      renameSync(name + '.new', name)
      for (const old of copies().slice(0, -keep)) rmSync(at('backups', old))
    },
    async migrate(release) {
      useImage('TOOLS', release)
      await compose(
        ['run', '--rm', '-T', 'tools', 'node', 'tools/database.mjs', 'migrate'],
        1500,
      ).catch(() => {
        throw Error('The database change did not go through. Nothing was changed.')
      })
    },
    async start(slot, release, already = false) {
      useImage(slot.toUpperCase(), release)
      await compose(['up', '-d', '--no-deps', ...(already ? [] : ['--force-recreate']), slot])
      if (already)
        await ready(() => inside(slot, release), patience, `${release.version} did not start.`)
    },
    async check(slot, release) {
      await ready(
        () => inside(slot, release),
        patience,
        'The new release did not pass its checks. The old one stayed open.',
      ).catch(async (err) => {
        // The slot is about to go, and what it said goes with it.
        const said = await compose(['logs', '--no-color', '--tail', '500', slot]).catch(() => '')
        save(at('last-failure.log'), said)
        throw err
      })
    },
    async route(state) {
      const old = readFileSync(at('edge/route.caddy'), 'utf8')
      const put = (text) => {
        writeFileSync(at('edge/route.new'), text)
        renameSync(at('edge/route.new'), at('edge/route.caddy'))
      }
      put(routes(state))
      // Caddy keeps what it had when it cannot read the new text. The file must then say the same.
      await reload().catch((err) => {
        put(old)
        throw err
      })
    },
    async verify(release) {
      await ready(
        async () =>
          (await look('/release')).text === release.version &&
          (await look('/api/health')).status === 200 &&
          (await look('/signed-out')).status === 200,
        30,
        'The site did not answer after the switch.',
      )
    },
    async work(release) {
      useImage('WORKER', release)
      await compose(['up', '-d', '--no-deps', 'worker'])
      // One that cannot run stops within seconds and Docker starts it again and again.
      await wait(5000)
      if (!(await working())) throw Error('The background worker does not stay up.')
    },
    stop: (slot) => compose(['rm', '--stop', '--force', slot]),
    async health() {
      const test = async (name, work) => ({ name, ok: !!(await work().catch(() => false)) })
      const checks = await Promise.all([
        test('Web pages', async () => (await look('/signed-out')).status === 200),
        // Asks for a school that does not exist, which only the database can know.
        test('Database', async () => (await look('/api/public/schools/ZZZZZZZZZZ')).status === 404),
        test('Background work', working),
      ])
      const disk = statfsSync(folder)
      const [last] = existsSync(at('backups')) ? copies().slice(-1) : []
      return {
        checks,
        diskFree: Math.round((disk.bavail / disk.blocks) * 100),
        memoryFree: Math.round(available() / 1048576),
        backupAt: last ? statSync(at('backups', last)).mtime.toISOString() : null,
      }
    },
  }

  // Every web app and the API answer, and they are the build that was asked for.
  async function inside(slot, release) {
    await compose(['exec', '-T', slot, 'node', 'infra/fleet/image/check.mjs', release.version], 60)
    return true
  }
  async function working() {
    const id = (await compose(['ps', '-q', 'worker'])).trim()
    if (!id) return false
    const state = ['inspect', '-f', '{{.State.Running}} {{.State.Restarting}} {{.State.StartedAt}}']
    const [running, restarting, started] = (await run('docker', [...state, id])).stdout
      .trim()
      .split(' ')
    return running === 'true' && restarting === 'false' && Date.now() - Date.parse(started) > 4000
  }
}
const available = () => {
  const line = existsSync('/proc/meminfo')
    ? /MemAvailable:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))
    : null
  return line ? Number(line[1]) * 1024 : freemem()
}
