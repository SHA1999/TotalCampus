// Copies of the database away from this server, in any store that speaks the S3 protocol. WAL-G does the work
// inside the database container: a full copy each day and every change in between within about five minutes, all
// encrypted here first. Once a week the newest copy is rebuilt and read in full beside the school. See docs/backups.md.
import { execFile } from 'node:child_process'
import {
  chmodSync,
  chownSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const hour = 3600000
// The user of the database inside its container.
const databaseUser = 999
const data = '/var/lib/postgresql/data'
const blank = { revision: null, asked: null, place: null, last: null, tested: null, problem: '' }
// Everything that opens the database and the files, and that the database copy does not hold. Uploaded files
// are not in it, and neither is what belongs to this machine alone.
const keyFiles = ['home', 'identity.env', 'database.env', 'files.env', 'app.env']

// Turns the store that the portal sent into settings for WAL-G. They are read by a shell, so nothing odd passes.
export function copySettings(s, place) {
  const values = {
    WALG_S3_PREFIX: `s3://${s.bucket}/${place}`,
    AWS_ENDPOINT: s.endpoint,
    AWS_REGION: s.region,
    AWS_ACCESS_KEY_ID: s.accessKey,
    AWS_SECRET_ACCESS_KEY: s.secretKey,
    AWS_S3_FORCE_PATH_STYLE: true,
    WALG_LIBSODIUM_KEY: s.encryptionKey,
    WALG_LIBSODIUM_KEY_TRANSFORM: 'hex',
    WALG_COMPRESSION_METHOD: 'zstd',
    // A small server does other things as well. Four parts of 8 MB at a time need little memory.
    WALG_UPLOAD_CONCURRENCY: 4,
    WALG_DOWNLOAD_CONCURRENCY: 4,
    WALG_S3_MAX_PART_SIZE: 8388608,
    WALG_S3_MAX_RETRIES: 4,
    // Two databases that write to one place would ruin each other's copies.
    WALG_PREVENT_WAL_OVERWRITE: true,
    // Asking for the versioning of a bucket needs a right that a key for its objects does not have.
    S3_ENABLE_VERSIONING: 'disabled',
    PGHOST: '/var/run/postgresql',
    PGUSER: 'tc_owner',
    PGDATABASE: 'postgres',
  }
  for (const [name, value] of Object.entries(values))
    if (!/^[\w.:/+=~@-]+$/.test(String(value)))
      throw Error(`The backup setting ${name} makes no sense.`)
  if (!/^[0-9a-f]{64}$/.test(s.encryptionKey))
    throw Error('The key for the backups makes no sense.')
  return Object.entries(values)
    .map(([k, v]) => `${k}=${v}\n`)
    .join('')
}

// `compose` runs Docker Compose for this server and `image` names the release that brings WAL-G along.
export function copies({ folder, project, compose, image }) {
  const at = (...path) => join(folder, 'backup', ...path)
  const put = (name, text) => {
    writeFileSync(at(name + '.new'), text, { mode: 0o400 })
    own(at(name + '.new'))
    renameSync(at(name + '.new'), at(name))
  }
  const own = (path) => process.getuid?.() === 0 && chownSync(path, databaseUser, databaseUser)
  const read = () =>
    existsSync(at('status.json'))
      ? { ...blank, ...JSON.parse(readFileSync(at('status.json'), 'utf8')) }
      : blank
  const note = (more) => {
    const next = { ...read(), ...more }
    writeFileSync(at('status.new'), JSON.stringify(next, null, 2), { mode: 0o600 })
    renameSync(at('status.new'), at('status.json'))
    return next
  }
  const inside = (args, seconds, settings) =>
    compose(
      ['exec', '-T', '-u', 'postgres', '-e', 'SETTINGS=' + settings, 'database', ...args],
      seconds,
    )
  const tool = (args, seconds = 120, settings = 'backup.env') =>
    inside(['sh', '/backup/copies-tool.sh', ...args], seconds, settings)
  const ask = async (query) =>
    (
      await compose(
        [
          ...['exec', '-T', 'database', 'psql', '-U', 'tc_owner', '-d', 'postgres'],
          ...['-Atqc', query],
        ],
        60,
      )
    ).trim()
  // What went wrong in full is in the journal of this server. The portal gets one plain sentence.
  const or = (message) => (err) => {
    console.error(err.message)
    throw Error(message)
  }

  // WAL-G and the list of certificate authorities come with the release, so they are signed like the rest.
  async function fetchTool() {
    const from = image()
    if (!from) throw Error('Backups begin after the first release.')
    if (read().tool === from && existsSync(at('wal-g'))) return
    const { stdout } = await run('docker', ['create', from])
    const id = stdout.trim()
    try {
      rmSync(at('tool'), { recursive: true, force: true })
      await run('docker', ['cp', id + ':/opt/copies', at('tool')], { timeout: 120000 })
    } catch (err) {
      or('This release cannot make backups yet. Update the server first.')(err)
    } finally {
      await run('docker', ['rm', '-v', id]).catch(() => {})
    }
    for (const name of ['wal-g', 'ca.crt']) {
      chmodSync(at('tool', name), 0o755)
      renameSync(at('tool', name), at(name))
    }
    rmSync(at('tool'), { recursive: true })
    note({ tool: from })
  }

  const list = async (settings) => {
    const said = await tool(['backup-list', '--detail', '--json'], 120, settings)
    // An empty place answers with nothing or with a remark.
    const found = said.trim().startsWith('[') ? JSON.parse(said) : []
    return found
      .map((b) => ({ name: b.backup_name, at: Date.parse(b.finish_time) }))
      .sort((a, b) => a.at - b.at)
  }
  const names = async (path, settings) =>
    (await tool(['st', 'ls', ...(path ? [path] : [])], 120, settings))
      .split('\n')
      .map((line) => /^(?:obj|dir) .* UTC (?:\S*\/)?([^/\s]+)\/?\s*$/.exec(line)?.[1])
      .filter(Boolean)
      .sort()

  // A name that sorts by time.
  const stamp = (ms) => new Date(ms).toISOString().slice(0, 19).replace(/:/g, '-')
  async function sendKeys() {
    const file = at('state', 'keys.tar')
    try {
      await run('tar', [
        ...['-C', folder, '--exclude=home/files', '--exclude=home/ca.pem', '-cf', file],
        ...keyFiles.filter((name) => existsSync(join(folder, name))),
      ])
      chmodSync(file, 0o600)
      own(file)
      await tool(['st', 'put', '/backup/state/keys.tar', `keys/${stamp(Date.now())}.tar`])
    } finally {
      rmSync(file, { force: true })
    }
  }
  // The keys as they were at a moment, or the first ones after it.
  async function fetchKeys(settings, moment = Date.now()) {
    const all = await names('keys/', settings)
    const name = all.filter((x) => x.slice(0, 19) <= stamp(moment)).at(-1) ?? all[0]
    const file = at('state', 'keys-back.tar')
    rmSync(file, { force: true })
    if (!name) throw Error('The store has no copy of the keys.')
    await tool(['st', 'get', 'keys/' + name, '/backup/state/keys-back.tar'], 120, settings)
    const { stdout } = await run('tar', ['-tf', file])
    if (!stdout.split('\n').includes('home/owner.key'))
      throw Error('The copy of the keys is not complete.')
    return file
  }

  // A full copy, the keys, and then the end of what is older than the school wants to keep.
  async function copy() {
    const { keepDays } = read()
    await fetchTool()
    // Before the copy, so that a gap during it leads to another one.
    rmSync(at('state', 'gap'), { force: true })
    await tool(['backup-push', data], 4 * 3600).catch(
      or('The full copy did not reach the store. It is tried again every 15 minutes.'),
    )
    // After a restore the database is on a new line of history, which later restores have to know.
    await inside(
      [
        ...['sh', '-c'],
        `for f in ${data}/pg_wal/*.history; do [ -f "$f" ] || continue; sh /backup/copies-tool.sh wal-push "$f" || exit 1; done`,
      ],
      300,
      'backup.env',
    ).catch(or('The history of the database did not reach the store.'))
    await sendKeys().catch(or('The keys did not reach the store.'))
    const all = await list()
    note({ last: new Date(all.at(-1).at).toISOString(), problem: '' })
    // The oldest day that is kept needs the full copy before it.
    const old = all.filter((b) => b.at <= Date.now() - keepDays * 24 * hour)
    if (old.length > 1) {
      await tool(['delete', 'before', old.at(-1).name, '--confirm'], 1800).catch(
        or('Old copies could not be deleted from the store. New ones are made as before.'),
      )
      for (const name of await names('keys/'))
        if (name.slice(0, 19) < stamp(old.at(-1).at - hour))
          await tool(['st', 'rm', 'keys/' + name])
    }
  }

  // Rebuilds a copy in a volume of its own and reads all of it. `time` is an ISO moment or nothing.
  async function rebuild({ settings = 'backup.env', time }) {
    const all = await list(settings)
    const from = (time ? all.filter((b) => b.at <= Date.parse(time)) : all).at(-1)
    if (!from)
      throw Error(
        all.length
          ? `The oldest copy is from ${new Date(all[0].at).toISOString()}.`
          : 'There is no copy in the store yet.',
      )
    const size = Number(await ask('SELECT sum(pg_database_size(oid)) FROM pg_database'))
    const disk = statfsSync(folder)
    if (disk.bavail * disk.bsize < size * 1.5 + 3e9)
      throw Error('There is not enough free disk to rebuild a copy beside the school.')
    await clear()
    const said = await compose(
      [
        ...['run', '--rm', '-T', '-e', 'SETTINGS=' + settings, '-e', 'NAME=' + from.name],
        ...['-e', 'TIME=' + (time ?? '').replace('T', ' ').replace('Z', '+00'), 'rebuild'],
      ],
      6 * 3600,
    ).catch(or('The copy could not be rebuilt.'))
    const found = JSON.parse(said.trim().split('\n').at(-1))
    // Nothing changed since the full copy.
    return { ...found, until: found.until || new Date(from.at).toISOString() }
  }
  const volume = project + '_rebuilt'
  // Also after an agent that stopped in the middle.
  async function clear() {
    const label = (name, value) => ['--filter', `label=com.docker.compose.${name}=${value}`]
    const { stdout } = await run('docker', [
      ...['ps', '-aq', ...label('project', project), ...label('service', 'rebuild')],
    ])
    for (const id of stdout.split('\n').filter(Boolean)) await run('docker', ['rm', '-f', id])
    await run('docker', ['volume', 'rm', '-f', volume]).catch(() => {})
  }
  async function drill() {
    try {
      const { schools } = await rebuild({})
      rmSync(await fetchKeys(), { force: true })
      const now = Number(await ask(`SELECT count(*) FROM campus.schools WHERE id<>'platform'`))
      if (schools !== now) throw Error('The rebuilt copy does not hold the school.')
      note({ tested: new Date().toISOString(), problem: '' })
    } finally {
      await clear().catch((err) => console.error(err.message))
    }
  }

  let going = null
  let waitUntil = 0
  const later = (problem) => {
    note({ problem })
    waitUntil = Date.now() + hour / 4
  }
  let seen = { at: 0 }
  return {
    volume,
    clear,
    list,
    names,
    rebuild,
    fetchKeys,
    // Brings the scripts that the database container uses. Its folder is readable to everybody inside and to
    // nobody else on the machine, because the folder above it is closed.
    setup(stack) {
      mkdirSync(at('state'), { recursive: true })
      own(at('state'))
      chmodSync(at('state'), 0o700)
      for (const name of readdirSync(stack).filter((n) => /^copies-\w+\.sh$/.test(n)))
        cpSync(join(stack, name), at(name))
    },
    // What the portal wants. New settings are tried before the old ones go, and `settings` is nothing when the
    // copies are to stop. What is in the store stays there.
    async keep({ revision, settings }) {
      const old = read()
      if (old.asked === revision && Date.now() < waitUntil) return
      note({ asked: revision })
      if (!settings) {
        rmSync(at('backup.env'), { force: true })
        return note({ ...blank, revision, asked: revision })
      }
      try {
        await fetchTool()
        const system = await ask('SELECT system_identifier FROM pg_control_system()')
        // After a restore the place is that of the copies it came from.
        const kept = old.place?.startsWith(settings.prefix + '/') && existsSync(at('backup.env'))
        const place = kept ? old.place : `${settings.prefix}/${system}`
        put('trial.env', copySettings(settings, place))
        for (const step of [['put', '/backup/ca.crt', 'trial'], ['ls'], ['rm', 'trial.zst']])
          await tool(['st', ...step], 120, 'trial.env').catch(
            or('The store did not accept a trial file. Check its address, bucket and key.'),
          )
        const where = `${settings.endpoint} ${settings.bucket}`
        renameSync(at('trial.env'), at('backup.env'))
        // Failures of the old settings no longer count.
        await ask(`SELECT pg_stat_reset_shared('archiver')`)
        const same = kept && old.where === where
        note({
          ...{ revision, place, where, keepDays: settings.keepDays, problem: '' },
          ...(same ? {} : { last: null, tested: null }),
        })
        waitUntil = 0
      } catch (err) {
        later(err.message.slice(0, 200))
        throw err
      }
    },
    // Does what is due, one thing at a time, while the agent goes on asking for work.
    tend() {
      if (going) return going
      const s = read()
      const due = (since, days) => !since || Date.now() - Date.parse(since) > days * 24 * hour
      if (!s.place || Date.now() < waitUntil) return Promise.resolve()
      const work =
        due(s.last, 1) || existsSync(at('state', 'gap')) ? copy : due(s.tested, 7) ? drill : null
      if (!work) return Promise.resolve()
      going = work()
        .then(() => (seen = { at: 0 }))
        .catch((err) => {
          console.error(err.message)
          later(err.message.slice(0, 200))
        })
        .finally(() => (going = null))
      return going
    },
    // For the portal. `until` is the moment up to which everything is in the store.
    async health() {
      const { revision, last, tested, problem, place } = read()
      if (!place) return { revision, last: null, until: null, tested: null, problem }
      if (Date.now() - seen.at > 30000) {
        const [until, failing] = (
          await ask(`SELECT to_char(last_archived_time AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            coalesce(last_failed_time > coalesce(last_archived_time,'-infinity'),false) FROM pg_stat_archiver`).catch(
            () => '|',
          )
        ).split('|')
        seen = { at: Date.now(), until: until || null, failing: failing === 't' }
      }
      const gap = existsSync(at('state', 'gap'))
      return {
        ...{ revision, last, tested, until: seen.until },
        problem:
          problem ||
          (gap || seen.failing ? 'The latest changes do not reach the store. Trying again.' : ''),
      }
    },
    // The settings for a restore: the store of this server or of a recovery file, and the place inside it that
    // holds the copies. Each database that this server ever had has a place of its own.
    async source({ recovery, from }) {
      await fetchTool()
      const s = read()
      const base = recovery?.prefix ?? s.place?.replace(/\/[^/]+$/, '')
      if (!base) throw Error('No store is known here. Give the recovery file with --recovery.')
      const text = (place) =>
        recovery
          ? copySettings(recovery, place)
          : readFileSync(at('backup.env'), 'utf8').replace(
              /^(WALG_S3_PREFIX=s3:\/\/[^/]+\/).*$/m,
              `$1${place}`,
            )
      put('restore.env', text(base))
      const found = []
      for (const name of await names('', 'restore.env').catch(
        or('The store does not answer. Check the address, the bucket and the key.'),
      )) {
        put('restore.env', text(`${base}/${name}`))
        const all = await list('restore.env')
        if (all.length) found.push({ name, first: all[0].at, last: all.at(-1).at })
      }
      const system = await ask('SELECT system_identifier FROM pg_control_system()')
      const lines = found.map(
        (f) =>
          `  ${f.name}  full copies from ${new Date(f.first).toISOString()} to ${new Date(f.last).toISOString()}${f.name === system ? '  (this database)' : ''}`,
      )
      const chosen = from ? found.find((f) => f.name === from) : found.length === 1 && found[0]
      if (!chosen)
        throw Error(
          found.length
            ? `Choose which copies to use, with --from and the number:\n${lines.join('\n')}`
            : 'There are no copies in this store.',
        )
      const place = `${base}/${chosen.name}`
      put('restore.env', text(place))
      return { settings: 'restore.env', place }
    },
    // After a restore the copies go on in the place that they came from, with a new full copy first.
    resume(place) {
      if (!read().revision) return rmSync(at('restore.env'))
      renameSync(at('restore.env'), at('backup.env'))
      note({ place, last: null, tested: null, problem: '' })
    },
  }
}
