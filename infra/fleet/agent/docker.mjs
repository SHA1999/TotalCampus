// The driver for a real server: PostgreSQL, Caddy, Keycloak, two slots for the app and one background worker, as
// described in ../stack/compose.yml. `folder` holds the settings of this server and everything it saves.
import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  chownSync,
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { freemem, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { copies as away } from './copies.mjs'
import { imageOf } from './release.mjs'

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

// Runs a program and hands it text that must not show up in the list of processes.
const feed = (command, args, input, seconds) =>
  new Promise((done, fail) => {
    const child = execFile(command, args, { timeout: seconds * 1000 }, (err, out, said) =>
      err ? fail(Error(said || err.message)) : done(out),
    )
    child.stdin.end(input)
  })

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
  const useImage = (service, release, apps) =>
    save(
      at('images.env'),
      settings({
        ...images(),
        [service + '_IMAGE']: imageOf(release, apps),
        [service + '_RELEASE']: release.version,
        [service + '_APPS']: (apps ?? []).join(','),
      }),
    )
  const tool = (seconds, ...args) =>
    compose(['run', '--rm', '-T', 'tools', 'node', ...args], seconds)
  // A practice server uses the built-in demo sign-in and has no Keycloak.
  const identity = () =>
    existsSync(at('identity.env')) && !!readFileSync(at('identity.env'), 'utf8')
  const alignRealm = () =>
    tool(300, 'tools/keycloak.mjs', 'apply').catch(() => {
      throw Error('The sign-in could not be set up. Nothing was changed.')
    })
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
  const far = away({ folder, project, compose, image: () => images().TOOLS_IMAGE })
  // Each copy is one file for the school and one for the sign-in, with the same beginning.
  const signInCopy = '.identity.dump'
  const copies = () =>
    readdirSync(at('backups'))
      .filter((name) => name.endsWith('.dump') && !name.endsWith(signInCopy))
      .sort()
  async function dump(database, name) {
    const child = spawn(
      'docker',
      [...base, ...files, 'exec', '-T', 'database'].concat([
        'pg_dump',
        '-U',
        'tc_owner',
        '-d',
        database,
        '-Fc',
      ]),
      { stdio: ['ignore', 'pipe', 'inherit'] },
    )
    const file = createWriteStream(name + '.new', { mode: 0o600 })
    child.stdout.pipe(file)
    try {
      const [code] = await Promise.all([
        new Promise((done, fail) => child.on('close', done).on('error', fail)),
        new Promise((done, fail) => file.on('finish', done).on('error', fail)),
      ])
      if (code || !statSync(name + '.new').size) throw Error('pg_dump did not finish')
      renameSync(name + '.new', name)
    } catch (err) {
      // For example a full disk. Half a copy would only make that worse.
      child.kill()
      rmSync(name + '.new', { force: true })
      console.error(err.message)
      throw Error('The database could not be copied.')
    }
  }

  return {
    // Makes the folder, the keys and the settings. Running it again keeps every key and only brings the files
    // of the stack and the address up to date.
    async setup({ site, http = 80, https = 443, practice = false, privateCertificate = false }) {
      for (const name of ['', 'home', 'edge', 'backups', 'themes', 'trust'])
        mkdirSync(at(name), { recursive: true })
      for (const name of ['', 'backups']) chmodSync(at(name), 0o700)
      const stack = join(import.meta.dirname, '../stack')
      cpSync(join(stack, 'compose.yml'), at('compose.yml'))
      cpSync(join(stack, 'Caddyfile'), at('edge/Caddyfile'))
      far.setup(stack)
      // Beside the stack on a server, and in its usual place in the repository.
      const themes = [join(stack, 'themes'), join(stack, '../../keycloak/themes')].find(existsSync)
      cpSync(themes, at('themes'), { recursive: true })
      const secret = () => randomBytes(32).toString('hex')
      if (!existsSync(at('home/owner.key'))) {
        const key = secret()
        save(at('home/owner.key'), key)
        save(at('database.env'), settings({ POSTGRES_USER: 'tc_owner', POSTGRES_PASSWORD: key }))
      }
      if (process.getuid?.() === 0)
        for (const name of ['home', 'home/owner.key']) chownSync(at(name), appUser, appUser)
      if (!existsSync(at('identity.env')))
        save(
          at('identity.env'),
          practice
            ? ''
            : settings({
                KC_DB_URL: 'jdbc:postgresql://database:5432/identity',
                KC_DB_USERNAME: 'identity',
                KC_DB_PASSWORD: secret(),
                KC_BOOTSTRAP_ADMIN_USERNAME: 'campus-admin',
                KC_BOOTSTRAP_ADMIN_PASSWORD: secret(),
              }),
        )
      const url = new URL(site)
      const issuer = identity() ? url.origin + '/identity' : ''
      const before = existsSync(at('server.env')) ? readFileSync(at('server.env'), 'utf8') : ''
      const now = settings({
        TC_HOME: '/home/campus',
        TC_DB_HOST: 'database',
        TC_STAFF_ONLY: 1,
        TC_DEMO_SELECTOR: 0,
        NEXT_TELEMETRY_DISABLED: 1,
        ...(issuer
          ? {
              TC_ENV: 'production',
              TC_ORIGINS: 'web=' + url.origin,
              TC_KEYCLOAK_ADMIN_URL: 'http://identity:8080/identity',
            }
          : { TC_AUTH: 'local' }),
        ...(privateCertificate ? { NODE_EXTRA_CA_CERTS: '/home/campus/ca.pem' } : {}),
      })
      save(at('server.env'), now)
      // On this disk, until the portal sends a bucket.
      if (!existsSync(at('files.env')))
        save(
          at('files.env'),
          settings({
            STORAGE_PROVIDER: 'filesystem',
            STORAGE_DIRECTORY: '/home/campus/files',
            STORAGE_SINGLE_SERVER: 1,
          }),
        )
      if (!existsSync(at('app.env'))) cpSync(join(stack, 'app.env.example'), at('app.env'))
      chmodSync(at('app.env'), 0o600)
      if (!existsSync(at('images.env'))) save(at('images.env'), '')
      if (!existsSync(at('edge/route.caddy'))) writeFileSync(at('edge/route.caddy'), routes({}))
      writeFileSync(at('edge/options.caddy'), privateCertificate ? '{\n\tlocal_certs\n}\n' : '')
      save(
        at('site.env'),
        settings({
          SITE: url.origin,
          SITE_HOST: /^[\d.]+$|:/.test(url.hostname) ? 'site.internal' : url.hostname,
          IDENTITY_URL: issuer,
          HTTP_PORT: http,
          HTTPS_PORT: https,
          STATUS_PORT: status,
        }),
      )
      await compose(['up', '-d', '--wait', 'database', 'edge'], 900)
      await reload()
      if (privateCertificate) {
        const root = '/data/caddy/pki/authorities/local/root.crt'
        let text
        await ready(
          async () => (text = await compose(['exec', '-T', 'edge', 'cat', root], 30)),
          60,
          'The certificate was not made.',
        )
        // For the app and for the sign-in, which call each other over https as well.
        for (const name of ['home', 'trust'])
          writeFileSync(at(name, 'ca.pem'), text, { mode: 0o644 })
      }
      if (issuer) {
        await identityDatabase()
        await compose(['up', '-d', '--wait', 'identity'], 900)
      }
      // The address changed on a server that is in use.
      if (before && before !== now && images().TOOLS_IMAGE) {
        if (issuer) await alignRealm()
        const running = (await compose(['ps', '--services'])).trim().split('\n')
        await compose([
          'up',
          '-d',
          '--no-deps',
          ...running.filter((s) => /blue|green|worker/.test(s)),
        ])
      }
    },
    // From the first job of a new server, before anything was saved. A setting in app.env still wins.
    async files({ provider, endpoint, region, bucket, accessKey, secretKey }) {
      const values = {
        STORAGE_PROVIDER: provider,
        STORAGE_ENDPOINT: endpoint,
        STORAGE_REGION: region,
        STORAGE_BUCKET: bucket,
        STORAGE_ACCESS_KEY: accessKey,
        STORAGE_SECRET_KEY: secretKey,
      }
      if (!Object.values(values).every((v) => /^[\w.:/+=~@-]+$/.test(v)))
        throw Error('The portal sent a bucket that makes no sense.')
      save(at('files.env'), settings(values))
    },
    // `registry` is a name and a token that may only read. It is used once and not kept on this server.
    async fetch(release, registry, apps) {
      const image = imageOf(release, apps)
      // One that is kept for going back needs neither the registry nor room.
      if (await run('docker', ['image', 'inspect', image]).catch(() => false)) return
      const disk = statfsSync(folder)
      if ((disk.bavail * disk.bsize) / 1e9 < 5) throw Error('Less than 5 GB of disk is free.')
      const config = registry && mkdtempSync(join(tmpdir(), 'campus-registry-'))
      if (registry) {
        const auth = Buffer.from(`${registry.user}:${registry.token}`).toString('base64')
        save(join(config, 'config.json'), JSON.stringify({ auths: { [registry.host]: { auth } } }))
      }
      const env = { ...process.env, ...(config ? { DOCKER_CONFIG: config } : {}) }
      await run('docker', ['pull', '--quiet', image], { timeout: 1500000, env })
        .catch((err) => {
          console.error(err.stderr || err.message)
          throw Error('The release could not be fetched from the registry.')
        })
        .finally(() => config && rmSync(config, { recursive: true, force: true }))
    },
    // A quick copy on this disk, for a mistake or a database change that went wrong. See docs/backups.md.
    async backup() {
      // What an agent that was stopped in the middle left behind, and the sign-in without its school.
      const whole = copies()
      for (const file of readdirSync(at('backups')))
        if (
          file.endsWith('.new') ||
          (file.endsWith(signInCopy) && !whole.includes(file.replace(signInCopy, '.dump')))
        )
          rmSync(at('backups', file), { force: true })
      const name = at('backups', new Date().toISOString().replace(/[:.]/g, '-'))
      try {
        if (identity()) await dump('identity', name + signInCopy)
        await dump('postgres', name + '.dump')
      } catch (err) {
        rmSync(name + signInCopy, { force: true })
        throw err
      }
      for (const old of copies().slice(0, -keep))
        for (const file of [old, old.replace(/\.dump$/, signInCopy)])
          rmSync(at('backups', file), { force: true })
    },
    async migrate(release, apps) {
      useImage('TOOLS', release, apps)
      await tool(1500, 'tools/database.mjs', 'migrate').catch(() => {
        throw Error('The database change did not go through. Nothing was changed.')
      })
    },
    // Brings the settings of the sign-in to what this release expects.
    async signIn(release, apps) {
      useImage('TOOLS', release, apps)
      if (identity()) await alignRealm()
    },
    async start(slot, release, apps, already = false) {
      useImage(slot.toUpperCase(), release, apps)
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
    async work(release, apps) {
      useImage('WORKER', release, apps)
      await compose(['up', '-d', '--no-deps', 'worker'])
      // One that cannot run stops within seconds and Docker starts it again and again.
      await wait(5000)
      if (!(await working())) throw Error('The background worker does not stay up.')
    },
    // Adds the school of this server and its first administrator, once. Returns how that person signs in.
    async school({ id, name, code, admin }) {
      if (identity())
        await ready(
          () =>
            tool(
              60,
              '-e',
              `fetch(process.env.KC_HOSTNAME+'/realms/totalcampus').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))`,
            ).then(() => true),
          240,
          'The address does not answer over https yet. Check that it points to this server and that ports 80 and 443 are open.',
        )
      await tool(
        300,
        ...['tools/school.mjs', 'add', '--once', '--id', id, '--name', name, '--admin', admin],
        ...['--code', code],
      ).catch(() => {
        throw Error('The school could not be added.')
      })
      const read = (file) =>
        existsSync(at('home', file)) ? JSON.parse(readFileSync(at('home', file), 'utf8')) : {}
      const login = 'staff-' + id
      if (!identity()) return { login, password: read('accounts.json')[id]?.password ?? '' }
      const username = `${login}@${id}`
      return { login: username, password: read('keycloak-accounts.json')[username] ?? '' }
    },
    stop: (slot) => compose(['rm', '--stop', '--force', slot]),
    // Deletes the images of other releases. One that a container or a setting still names stays, and if Docker
    // refuses one for another reason, it is tried again after the next update.
    async prune(releases) {
      const used = new Set([
        ...releases.flatMap((r) => [r.image, r.company]),
        ...Object.entries(images()).flatMap(([k, v]) => (k.endsWith('_IMAGE') ? [v] : [])),
      ])
      for (const name of new Set(releases.map((r) => r.image.split('@')[0]))) {
        const format = '{{.Repository}}@{{.Digest}}'
        const { stdout } = await run('docker', [
          'image',
          'ls',
          '--digests',
          '--format',
          format,
          name,
        ])
        for (const image of new Set(stdout.split('\n')))
          if (/@sha256:/.test(image) && !used.has(image))
            await run('docker', ['image', 'rm', image]).catch((err) =>
              console.error(err.stderr || err.message),
            )
      }
    },
    async health() {
      const test = async (name, work) => ({ name, ok: !!(await work().catch(() => false)) })
      const checks = await Promise.all([
        test('Web pages', async () => (await look('/signed-out')).status === 200),
        // Asks for a school that does not exist, which only the database can know.
        test('Database', async () => (await look('/api/public/schools/ZZZZZZZZZZ')).status === 404),
        test('Background work', working),
        ...(identity()
          ? [
              test('Sign-in', async () =>
                (await look('/identity/realms/totalcampus')).status === 200),
            ]
          : []),
      ])
      const disk = statfsSync(folder)
      const [last] = existsSync(at('backups')) ? copies().slice(-1) : []
      return {
        checks,
        diskFree: Math.round((disk.bavail / disk.blocks) * 100),
        memoryFree: Math.round(available() / 1048576),
        backupAt: last ? statSync(at('backups', last)).mtime.toISOString() : null,
        copies: await far.health(),
      }
    },
    // Copies away from this server.
    keep: far.keep,
    tend: far.tend,
    // Rebuilds the copies as they were at `time`, or the newest, and says what is in them. Changes nothing.
    async rehearse({ time, recovery, from }) {
      const { settings, place } = await far.source({ recovery, from })
      const found = await far.rebuild({ settings, time })
      return { ...found, place, keys: await far.fetchKeys(settings, time && Date.parse(time)) }
    },
    async forget({ keys }) {
      rmSync(keys, { force: true })
      await far.clear()
    },
    // Puts what was rebuilt in the place of the database, together with its keys. What was there stays in a
    // volume and a file of its own.
    async replace({ place, keys }, step) {
      await step('Closing the school')
      await compose(['stop', 'worker', 'blue', 'green', ...(identity() ? ['identity'] : [])], 180)
      await compose(['stop', 'database'], 180)
      const before = project + '_before_restore'
      await step(`Keeping the old database in the volume ${before}`)
      const move = `set -e
        find /before -mindepth 1 -delete; cp -a /now/. /before/
        find /now -mindepth 1 -delete; cp -a /rebuilt/. /now/; sync`
      const volumes = [
        ...['-v', project + '_database:/now', '-v', before + ':/before'],
        ...['-v', far.volume + ':/rebuilt'],
      ]
      await run(
        'docker',
        ['run', '--rm', ...volumes, '--entrypoint', 'sh', 'postgres:17-bookworm', '-c', move],
        { timeout: 6 * 3600000 },
      )
      await step('Putting back the keys')
      const old = ['home', 'identity.env', 'database.env', 'files.env', 'app.env']
      await run('tar', [
        '-C',
        folder,
        '--exclude=home/files',
        '-cf',
        at('before-restore.tar'),
        ...old,
      ])
      chmodSync(at('before-restore.tar'), 0o600)
      await run('tar', ['-C', folder, '-xpf', keys])
      rmSync(keys)
      far.resume(place)
      await far.clear()
      await step('Starting the database and the sign-in')
      await compose(['up', '-d', '--wait', 'database', ...(identity() ? ['identity'] : [])], 900)
    },
  }

  // The sign-in keeps its accounts in a database of its own, which its user alone may open.
  async function identityDatabase() {
    const password = /^KC_DB_PASSWORD=(\w+)$/m.exec(readFileSync(at('identity.env'), 'utf8'))[1]
    const psql = [...base, ...files, 'exec', '-T', 'database', 'psql', '-U', 'tc_owner']
    await feed(
      'docker',
      [...psql, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'],
      `SELECT 'CREATE ROLE identity LOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='identity')\\gexec
       ALTER ROLE identity PASSWORD '${password}';
       SELECT 'CREATE DATABASE identity OWNER identity' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname='identity')\\gexec
       REVOKE ALL ON DATABASE identity FROM PUBLIC;`,
      60,
    )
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
