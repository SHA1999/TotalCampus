// Starts a separate Keycloak with its own PostgreSQL in Docker, a fresh school database, the API and,
// when asked, the shell with every app or with the named ones. Nothing touches the containers or data of pnpm dev.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseEnv, promisify } from 'node:util'
import { webPort, zones } from '../../packages/workspace/zones.mjs'

const run = promisify(execFile)
export const shell = 'http://127.0.0.1:' + webPort
export const appOrigin = (app) => 'http://127.0.0.1:' + zones[app].port
export const accessSeconds = 40

export async function startStack({ web = false } = {}) {
  mkdirSync('.local', { recursive: true })
  const home = mkdtempSync(resolve('.local/keycloak-test-'))
  const project = process.env.TC_TEST_KEYCLOAK_PROJECT || 'totalcampus-keycloak-test'
  const apiPort = Number(process.env.TC_API_PORT || 4010)
  Object.assign(process.env, {
    TC_AUTH: 'keycloak',
    TC_HOME: home,
    // These tests cover sign-in. tests/storage covers MinIO.
    STORAGE_PROVIDER: 'filesystem',
    STORAGE_DIRECTORY: resolve(home, 'files'),
    TC_DB_PORT: process.env.TC_TEST_DB_PORT || '55437',
    TC_KEYCLOAK_HOME: resolve(home, 'keycloak'),
    TC_KEYCLOAK_PORT: process.env.TC_TEST_KEYCLOAK_PORT || '8182',
    TC_KEYCLOAK_PROJECT: project,
    // Short enough to watch tokens expire and renew.
    TC_ACCESS_TOKEN_SECONDS: String(accessSeconds),
  })
  delete process.env.TC_ORIGINS
  const tool = (file, cmd) =>
    execFileSync(process.execPath, [file, cmd], { stdio: ['ignore', 'inherit', 'inherit'] })
  const servers = []
  const stop = async () => {
    for (const proc of servers)
      if (proc.exitCode === null) {
        const exited = once(proc, 'exit')
        proc.kill()
        await exited
      }
    try {
      tool('tools/keycloak.mjs', 'reset')
    } finally {
      tool('tools/database.mjs', 'stop')
      rmSync(home, { recursive: true, force: true })
    }
  }
  try {
    tool('tools/database.mjs', 'start')
    tool('tools/database.mjs', 'seed')
    tool('tools/keycloak.mjs', 'start')
    const serve = (cwd, args) => {
      const proc = spawn(process.execPath, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] })
      servers.push(proc)
      return proc
    }
    const ready = async (proc, url) => {
      for (let i = 0; i < 200; i++) {
        if (proc.exitCode !== null) throw Error('Server stopped: ' + url)
        if (
          await fetch(url).then(
            (r) => r.ok,
            () => false,
          )
        )
          return
        await delay(200)
      }
      throw Error('Server did not start: ' + url)
    }
    const api = 'http://127.0.0.1:' + apiPort
    const waits = [ready(serve('.', ['apps/api/dist/index.js']), api + '/health')]
    if (web) {
      const next = ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p']
      for (const [app, port] of [
        ['web', webPort],
        ...Object.entries(zones)
          .filter(([name]) => web === true || web.includes(name))
          .map(([name, zone]) => [name, zone.port]),
      ])
        waits.push(
          ready(
            serve('apps/' + app, [...next, String(port)]),
            `http://127.0.0.1:${port}/signed-out`,
          ),
        )
    }
    await Promise.all(waits)
    const settings = JSON.parse(readFileSync(home + '/oidc.json', 'utf8'))
    const accounts = JSON.parse(readFileSync(home + '/keycloak-accounts.json', 'utf8'))
    const docker = (...args) => run('docker', args)
    return { home, project, api, settings, accounts, stop, tool, docker, admin: realmAdmin(home) }
  } catch (err) {
    await stop()
    throw err
  }
}

// The Keycloak administrator, standing in for someone who works in the admin console.
function realmAdmin(home) {
  const env = parseEnv(readFileSync(home + '/keycloak/keycloak.env', 'utf8'))
  return async (method, path, body) => {
    const login = await fetch(env.KC_HOSTNAME + '/realms/master/protocol/openid-connect/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'password',
        client_id: 'admin-cli',
        username: env.KC_BOOTSTRAP_ADMIN_USERNAME,
        password: env.KC_BOOTSTRAP_ADMIN_PASSWORD,
      }),
    })
    const { access_token } = await login.json()
    const response = await fetch(env.KC_HOSTNAME + '/admin/realms/totalcampus' + path, {
      method,
      headers: { Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
    const text = await response.text()
    if (!response.ok) throw Error(`${method} ${path}: ${response.status} ${text}`)
    return text ? JSON.parse(text) : undefined
  }
}

// A small browser: follows no redirects by itself and keeps cookies for each server.
export function visitor(stack, app = 'web') {
  const jars = { app: new Map(), keycloak: new Map() }
  const host = new URL(stack.settings.apps[app].origin).host
  async function visit(jar, url, init = {}) {
    const cookies = jars[jar]
    const response = await fetch(url, {
      redirect: 'manual',
      ...init,
      headers: {
        cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; '),
        ...(jar === 'app' ? { 'x-forwarded-host': host } : {}),
        ...init.headers,
      },
    })
    for (const line of response.headers.getSetCookie()) {
      const [name, ...value] = line.split(';')[0].split('=')
      if (/max-age=0/i.test(line)) cookies.delete(name)
      else cookies.set(name, value.join('='))
    }
    return response
  }
  const field = (html) => /action="([^"]+)"/.exec(html)?.[1].replaceAll('&amp;', '&')
  // Fills in Keycloak's pages until it sends the visitor back, and returns that address.
  async function keycloak(url, username, password, next) {
    let response = await visit('keycloak', url)
    let asked = false
    for (let step = 0; step < 8; step++) {
      const location = response.headers.get('location')
      if (location) {
        if (location.includes('/callback')) return location
        response = await visit('keycloak', location)
        continue
      }
      const html = await response.text()
      let form
      if (/name="password-new"/.test(html)) {
        if (!next) return { mustChange: true }
        form = { 'password-new': next, 'password-confirm': next }
      } else {
        if (asked) return { refused: html }
        asked = true
        form = { username, password, credentialId: '' }
      }
      response = await visit('keycloak', field(html), {
        method: 'POST',
        body: new URLSearchParams(form),
      })
    }
    throw Error('Keycloak did not finish')
  }
  const web = stack.settings.apps.web.origin
  // Follows Keycloak to our page for families, or back to the app. Returns the last answer.
  async function follow(url) {
    for (let step = 0; step < 10; step++) {
      if (url.includes('/callback') || url.startsWith(web + '/family')) return { url }
      const ours = url.startsWith(web + '/api/')
      const response = ours
        ? await visit('app', stack.api + url.slice((web + '/api').length))
        : await visit('keycloak', url)
      const next = response.headers.get('location')
      if (!next) return { status: response.status, html: await response.text() }
      url = next
    }
    throw Error('Keycloak did not finish')
  }
  return {
    jars,
    follow,
    // Signs a student or parent in on our own page. `answer` posts what the page would.
    async familySignIn(school, answer, { back = '/' } = {}) {
      const query = new URLSearchParams({ family: school, return: back })
      const start = await visit('app', stack.api + '/auth/oidc/login?' + query)
      const { url: page } = await follow(start.headers.get('location'))
      const { pathname, searchParams } = new URL(page)
      if (pathname !== '/family/' + school) throw Error('Unexpected page ' + pathname)
      const result = await answer(searchParams.get('request'))
      if (result.status !== 200) return result
      const { url, html } = await follow(result.data.next)
      if (!url) throw Error('Keycloak refused: ' + html.slice(0, 2000))
      const done = await visit('app', stack.api + '/auth/oidc/callback' + new URL(url).search)
      return { location: done.headers.get('location') }
    },
    visit: (path, init) => visit('app', stack.api + path, init),
    async signIn(username, password, { next, back = '/' } = {}) {
      const start = await visit(
        'app',
        stack.api + '/auth/oidc/login?return=' + encodeURIComponent(back),
      )
      const result = await keycloak(start.headers.get('location'), username, password, next)
      if (typeof result !== 'string') return result
      const done = await visit('app', stack.api + '/auth/oidc/callback' + new URL(result).search)
      return { location: done.headers.get('location'), setCookie: done.headers.getSetCookie() }
    },
    // Signs in the way the phone app does. Returns what the app gets back and the proof it kept.
    async appSignIn(school, username, password) {
      const verifier = randomBytes(32).toString('base64url')
      const state = randomBytes(32).toString('base64url')
      const challenge = createHash('sha256').update(verifier).digest('base64url')
      const start = await visit(
        'app',
        stack.api + '/auth/app/login?' + new URLSearchParams({ school, state, challenge }),
      )
      let back = start.headers.get('location')
      if (!back.startsWith('campusweave:')) {
        const result = await keycloak(back, username, password)
        if (typeof result !== 'string') return result
        const done = await visit('app', stack.api + '/auth/app/callback' + new URL(result).search)
        back = done.headers.get('location')
      }
      const answer = Object.fromEntries(new URL(back).searchParams)
      return { ...answer, ours: answer.state === state, verifier }
    },
    async call(path, body, method = body ? 'POST' : 'GET') {
      const response = await visit('app', stack.api + '/' + path, {
        method,
        headers: {
          ...(method === 'GET' ? {} : { 'x-campus-request': '1' }),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body && JSON.stringify(body),
      })
      return { status: response.status, data: await response.json().catch(() => null) }
    },
    // Tokens as a native client would hold them, from the authorization code flow with PKCE.
    async tokens(username, password, { clientId = 'campus-cli', secret, redirect } = {}) {
      const uri = redirect ?? 'http://127.0.0.1/callback'
      const verifier = randomBytes(32).toString('base64url')
      const url =
        stack.settings.issuer +
        '/protocol/openid-connect/auth?' +
        new URLSearchParams({
          client_id: clientId,
          redirect_uri: uri,
          response_type: 'code',
          scope: 'openid',
          state: 'state',
          code_challenge_method: 'S256',
          code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        })
      const result = await keycloak(url, username, password)
      if (typeof result !== 'string') throw Error('Keycloak refused ' + username)
      const response = await fetch(stack.settings.issuer + '/protocol/openid-connect/token', {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          ...(secret ? { client_secret: secret } : {}),
          code: new URL(result).searchParams.get('code'),
          redirect_uri: uri,
          code_verifier: verifier,
        }),
      })
      return response.json()
    },
  }
}
export const bearer =
  (stack) =>
  async (path, token, init = {}) => {
    const response = await fetch(stack.api + '/' + path, {
      ...init,
      headers: { Authorization: 'Bearer ' + token, ...init.headers },
    })
    return { status: response.status, data: await response.json().catch(() => null) }
  }
export const chromiumPath = (chromium) =>
  process.env.CHROMIUM_PATH ||
  (!existsSync(chromium.executablePath()) && existsSync('/usr/bin/chromium')
    ? '/usr/bin/chromium'
    : undefined)
