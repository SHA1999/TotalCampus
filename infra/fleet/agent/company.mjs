// Turns an empty server with Docker into the company's own server, the one with the owner portal. Every other
// server is set up from that portal, so this is the only one that is started by hand. See docs/first-server.md.
//   sudo ./node agent/company.mjs --site https://portal.example.com --image ghcr.io/you/campusweave:1.4.0-company
//     --name "Your company" --owner "Your name"
// It uses the steps and the files of a school's server. Running it again goes on from where it stopped.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { parseArgs, promisify } from 'node:util'
import { fileStore } from './agent.mjs'
import { docker } from './docker.mjs'
import { install } from './update.mjs'

const run = promisify(execFile)
const text = { type: 'string' }
const { values: v } = parseArgs({
  options: { folder: text, site: text, image: text, name: text, owner: text },
})
const stop = (message) => {
  console.error('!! ' + message)
  process.exit(1)
}
const step = async (message) => console.log('== ' + message)
if (!v.site?.startsWith('https://')) stop('--site: give the address, which starts with https://.')
for (const name of ['image', 'name', 'owner']) if (!v[name]) stop(`--${name} is missing.`)
const folder = v.folder ?? '/opt/campusweave'
// The portal needs the ERP beside it, because every app builds on that one.
const apps = ['ERP', 'Platform']

try {
  await step('Fetching the image')
  await run('docker', ['pull', '--quiet', v.image], { timeout: 1500000 })
  const [about] = JSON.parse((await run('docker', ['image', 'inspect', v.image])).stdout)
  const files = ['run', '--rm', '--entrypoint', 'ls', v.image, 'packages/database/migrations']
  const migration = Math.max(
    ...(await run('docker', files)).stdout.split('\n').map((file) => parseInt(file, 10) || 0),
  )
  const version = about.Config.Env.find((e) => e.startsWith('TC_RELEASE='))?.slice(11)
  const [image] = about.RepoDigests ?? []
  if (!version || !image || !migration) stop('This is not an image of CampusWeave.')

  await step('Starting the database, the sign-in and the entry point')
  const driver = docker({ folder })
  await driver.setup({ site: v.site })
  const release = { version, image, company: image, migration, oldest: migration }
  const store = fileStore(join(folder, 'state.json'))
  await install({ driver, store, release, kind: 'Update', step, apps })

  await step('Waiting for the web certificate')
  const end = Date.now() + 240000
  const answers = () =>
    fetch(new URL('/identity/realms/totalcampus', v.site)).then(
      (r) => r.ok,
      () => false,
    )
  while (!(await answers())) {
    if (Date.now() > end)
      stop('The address does not answer. Does it point here, and are ports 80 and 443 open?')
    await wait(2000)
  }

  const read = (name) => {
    const file = join(folder, 'home', name)
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
  }
  const tool = (...args) =>
    run(
      'docker',
      [
        ...['compose', '-p', 'campusweave', '--project-directory', folder],
        ...['-f', join(folder, 'compose.yml'), '--env-file', join(folder, 'site.env')],
        ...['--env-file', join(folder, 'images.env'), 'run', '--rm', '-T', 'tools', 'node'],
        ...args,
      ],
      { timeout: 300000 },
    )
  if (!read('keycloak-accounts.json')?.['staff-platform@platform']) {
    await step('Opening the portal with its first owner')
    // An earlier try may have saved the portal and stopped before its owner could sign in.
    if (read('schools.json')?.some((s) => s.id === 'platform'))
      await tool('tools/keycloak.mjs', 'sync')
    else await tool('tools/platform.mjs', 'setup', '--name', v.name, '--owner', v.owner)
  }
  await step(`Ready: ${v.site}/platform`)
  console.log(`The first password is in ${join(folder, 'home/keycloak-accounts.json')}`)
} catch (err) {
  stop(String(err.stderr || err.message).trim())
}
