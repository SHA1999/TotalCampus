import { HttpException } from '@nestjs/common'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import {
  admit,
  checkProduction,
  claimRenewal,
  findIdentity,
  identityMode,
  keycloak,
  keycloakAdmin,
  KeycloakRefused,
  keycloakSettings,
  presentedSession,
  Problem,
  saveRenewal,
  stopSession,
  tokenState,
  type KeycloakApp,
} from '@campus/domain'
import { scoped } from '@campus/database'
import { log } from '@campus/monitoring'
import { actor, db, ticket } from './session'
import { device } from './device'

// Everything the API needs to talk to Keycloak. Read once, at the first use.
let connected: ReturnType<typeof connect> | undefined
function connect() {
  const settings = keycloakSettings()
  return { settings, oidc: keycloak(settings), admin: keycloakAdmin(settings) }
}
export const provider = () => (connected ??= connect())
// Fails at startup rather than at the first sign-in.
export function checkIdentity() {
  checkProduction(identityMode() === 'keycloak' ? provider().settings : undefined)
}

export const unavailable = () =>
  new HttpException('Sign-in is unavailable for a moment. Try again shortly.', 503)
const signInAgain = () => new HttpException('Sign in again to renew your session.', 401)

// The address the browser used, matched against the configured ones. A forged header can only
// pick another configured address, so it never decides where anyone is sent.
function hostApp(request: FastifyRequest) {
  const forwarded = request.headers['x-forwarded-host']
  const host = String(Array.isArray(forwarded) ? forwarded[0] : (forwarded ?? ''))
    .split(',')[0]
    .trim()
    .toLowerCase()
  const { apps } = provider().settings
  // The phone app has no address of its own. It never uses cookies.
  const names = (Object.keys(apps) as KeycloakApp[]).filter((name) => name !== 'mobile')
  return names.find((name) => new URL(apps[name]!.origin).host === host)
}
export const knownHost = (request: FastifyRequest) => !!hostApp(request)
export const appOf = (request: FastifyRequest): KeycloakApp => hostApp(request) ?? 'web'
const secure = (app: KeycloakApp) => provider().settings.apps[app]!.origin.startsWith('https://')
// Cookies ignore the port, so each app address has its own name.
export const sessionCookie = (app: KeycloakApp) =>
  (secure(app) ? '__Host-' : '') + 'tc_session_' + app
export function setCookie(
  reply: FastifyReply,
  app: KeycloakApp,
  name: string,
  value: string,
  seconds?: number,
  path = '/',
) {
  const parts = [name + '=' + value, 'Path=' + path, 'HttpOnly', 'SameSite=Lax']
  if (secure(app)) parts.push('Secure')
  if (seconds !== undefined) parts.push('Max-Age=' + seconds)
  reply.header('Set-Cookie', parts.join('; '))
}
export function readCookie(request: FastifyRequest, name: string) {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim()
  }
}

// How long the last verified token counts, by session. Saves a query on most requests. Ending a
// session is still checked in the database every time.
const fresh = new Map<string, number>()
const remember = (session: string, until: number) => {
  if (fresh.size > 10000) fresh.clear()
  fresh.set(session, until)
}
export const forget = (session: string) => fresh.delete(session)
// Renew a little early, so a token never runs out in the middle of a request.
const margin = 30000

// Keeps the Keycloak side of a cookie session current. Keycloak then confirms at least every few
// minutes that the account is enabled, the session is open and the roles still match.
export async function keepFresh(who: Omit<ReturnType<typeof actor>, 'app'>) {
  const { oidc, settings } = provider()
  const run = <T>(work: Parameters<typeof scoped<T>>[2]) => scoped(db, who, work)
  if ((fresh.get(who.session) ?? 0) - margin > Date.now()) return
  for (let attempt = 0; attempt < 40; attempt++) {
    const state = await run((tx) => tokenState(tx, who.session))
    if (!state) throw signInAgain()
    if (state.fresh - margin > Date.now()) return remember(who.session, state.fresh)
    const refreshToken = await run((tx) => claimRenewal(tx, who.session))
    if (refreshToken === undefined) {
      // Another request is renewing. Carry on while the old token is good, else wait for it.
      if (state.fresh > Date.now()) return
      await new Promise((resolve) => setTimeout(resolve, 250))
      continue
    }
    const app = (Object.keys(settings.apps) as KeycloakApp[]).find(
      (name) => settings.apps[name]!.clientId === state.client,
    )
    try {
      if (!app || !refreshToken) throw new KeycloakRefused('no_refresh_token')
      const grant = await oidc.renew(app, refreshToken)
      const identity = admit(await findIdentity(db, settings.issuer, grant.subject), grant)
      if (identity.school !== who.school || identity.login !== who.user)
        throw new KeycloakRefused('subject_mismatch')
      await run((tx) => saveRenewal(tx, who.session, grant))
      return remember(who.session, grant.expires)
    } catch (err) {
      if (err instanceof KeycloakRefused || err instanceof Problem) {
        await run((tx) => stopSession(tx, who.session, 'Ended by Keycloak'))
        throw signInAgain()
      }
      await run((tx) => saveRenewal(tx, who.session))
      if (state.fresh > Date.now()) return
      throw unavailable()
    }
  }
  throw unavailable()
}

// Another site cannot add this header without a CORS check, which the API never grants.
export const csrfHeader = 'x-campus-request'
export function checkOrigin(request: FastifyRequest) {
  if (['GET', 'HEAD'].includes(request.method)) return
  const origin = request.headers.origin
  const known = Object.values(provider().settings.apps).map((a) => a.origin)
  if (request.headers[csrfHeader] !== '1' || (origin && !known.includes(origin)))
    throw new HttpException('This request did not come from a CampusWeave page.', 403)
}

// A provider signature, the key of a server's agent or a one-time link protects these. They never carry a staff session.
const open =
  /^\/(health|public\/|fleet\/|hooks\/|auth\/oidc\/|auth\/app\/|auth\/family\/|learning\/media\/|fee-files\/)/

// Turns a session cookie or a Keycloak access token into the internal ticket the controllers read.
// The phone app sends its own ticket. Any other ticket in a header is read as a token and refused.
export async function authenticate(request: FastifyRequest) {
  const header = request.headers.authorization
  if (open.test(request.url)) return
  delete request.headers.authorization
  const { oidc, settings } = provider()
  if (header !== undefined) {
    if (/^Bearer [\w-]+(\.[\w-]+){6}$/.test(header)) {
      const who = actor(header)
      if (!who.app) throw signInAgain()
      await keepFresh(who)
      request.headers.authorization = header
      return
    }
    const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(header)?.[1]
    if (!token) throw signInAgain()
    try {
      const verified = await oidc.presented(token)
      const identity = admit(await findIdentity(db, settings.issuer, verified.subject), verified)
      const who = { school: identity.school, user: identity.login }
      const opened = await scoped(db, who, (tx) =>
        presentedSession(tx, verified, device(request.headers['user-agent'])),
      )
      request.headers.authorization = 'Bearer ' + ticket(who.school, who.user, opened).token
    } catch (err) {
      if (err instanceof KeycloakRefused) throw signInAgain()
      if (err instanceof Problem) throw new HttpException(err.message, err.status)
      throw unavailable()
    }
    return
  }
  const cookie = readCookie(request, sessionCookie(appOf(request)))
  // Refused here for every route, so a controller that forgot to check would still be closed.
  if (!cookie) throw signInAgain()
  checkOrigin(request)
  const ticketHeader = 'Bearer ' + cookie
  const who = actor(ticketHeader)
  if (who.app) throw signInAgain()
  await keepFresh(who)
  request.headers.authorization = ticketHeader
}

export function installGate(server: FastifyInstance) {
  server.addHook('onRequest', async (request, reply) => {
    if (identityMode() === 'local') return
    try {
      await authenticate(request)
    } catch (err) {
      const known = err instanceof HttpException ? err : unavailable()
      if (known !== err) log.error('Sign-in check failed', { err })
      return reply
        .code(known.getStatus())
        .header('Cache-Control', 'private, no-store')
        .send({ statusCode: known.getStatus(), message: known.message })
    }
  })
}
