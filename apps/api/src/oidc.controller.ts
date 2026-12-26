import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { schoolId, type CurrentSession } from '@campus/contracts'
import {
  admit,
  endKeycloakSessions,
  endSession,
  findIdentity,
  identityMode,
  KeycloakRefused,
  member,
  NotAdmitted,
  openKeycloakSession,
  openText,
  refreshTokenOf,
  sealText,
  stopSession,
  tokenState,
  type KeycloakApp,
} from '@campus/domain'
import { scoped, sql } from '@campus/database'
import { actor, db, run, ticket } from './session'
import { device } from './device'
import { twoStepCredential } from './accounts'
import {
  appOf,
  checkOrigin,
  forget,
  keepFresh,
  knownHost,
  provider,
  readCookie,
  sessionCookie,
  setCookie,
  unavailable,
} from './gate'

type Login = { state: string; nonce: string; verifier: string; back: string; until: number }
const loginCookie = 'tc_login_'
const loginPath = '/api/auth/oidc'
const loginSeconds = 1800

// Only a path on the same address. "//host" and "/\host" would leave it.
export function localPath(value: unknown) {
  const path = typeof value === 'string' ? value : ''
  if (!/^\/(?![/\\])[^\\\x00-\x1f]*$/.test(path) || path.length > 1000) return '/'
  return path.startsWith('/api/') || path.startsWith('/signed-out') ? '/' : path
}
const requireKeycloak = () => {
  if (identityMode() !== 'keycloak')
    throw new HttpException('This demo uses the built-in sign-in.', 404)
}

@Controller('auth')
export class OidcController {
  // Who is signed in and what they may open. App servers ask this before they serve a page.
  @Get('session') session(@Headers('authorization') auth: string): Promise<CurrentSession> {
    return run(auth, async (tx) => {
      const me = await member(tx)
      const [row] = (
        await tx.execute(
          sql`SELECT s.id,m.display_name FROM campus.schools s JOIN campus.memberships m ON m.school_id=s.id
           WHERE s.id=campus.school_ctx() AND m.user_id=campus.user_ctx()`,
        )
      ).rows
      return {
        school: row.id as CurrentSession['school'],
        login: me.login,
        name: String(row.display_name),
        permissions: me.permissions,
      }
    })
  }

  @Get('oidc/login') async login(
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
    @Query('return') back?: string,
    @Query('action') action?: string,
    @Query('switch') switchAccount?: string,
    @Query('family') family?: string,
  ) {
    requireKeycloak()
    const app = appOf(request)
    const { oidc, settings } = provider()
    // Cookies belong to one host name, so start from the address this product is configured for.
    if (!knownHost(request))
      return reply.redirect(
        settings.apps[app]!.origin +
          '/api/auth/oidc/login?' +
          new URLSearchParams({ return: localPath(back), ...(family ? { family } : {}) }),
        302,
      )
    let begun
    try {
      begun = await oidc.begin(app, {
        action: await this.action(request, app, action),
        switchAccount: switchAccount === '1',
        // Straight to the family page, for this school when it is named.
        family: family !== undefined,
        hint: family && schoolId.safeParse(family).success ? '@' + family : undefined,
      })
    } catch (err) {
      console.error('Could not start sign-in', (err as Error).name)
      return this.leave(reply, app, 'unavailable')
    }
    const login: Login = {
      state: begun.state,
      nonce: begun.nonce,
      verifier: begun.verifier,
      back: localPath(back),
      until: Date.now() + loginSeconds * 1000,
    }
    // Several tabs can be signing in at once, so each attempt has a cookie. Old attempts are dropped.
    const earlier = (request.headers.cookie ?? '')
      .split(';')
      .map((c) => c.split('=')[0].trim())
      .filter((name) => /^tc_login_[\w-]{16}$/.test(name))
    if (earlier.length >= 6)
      for (const name of earlier) setCookie(reply, app, name, '', 0, loginPath)
    const name = loginCookie + begun.state.slice(0, 16)
    setCookie(
      reply,
      app,
      name,
      sealText('login:' + app, JSON.stringify(login)),
      loginSeconds,
      loginPath,
    )
    return reply.redirect(begun.url, 302)
  }

  @Get('oidc/callback') async callback(
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
    @Query('state') state?: string,
    @Query('kc_action_status') actionStatus?: string,
  ) {
    requireKeycloak()
    const app = appOf(request)
    const { oidc, settings } = provider()
    const name = loginCookie + String(state ?? '').slice(0, 16)
    const sealed = /^tc_login_[\w-]{16}$/.test(name) ? readCookie(request, name) : undefined
    const opened = sealed && openText('login:' + app, sealed)
    const login = opened ? (JSON.parse(opened) as Login) : undefined
    if (sealed) setCookie(reply, app, name, '', 0, loginPath)
    if (!login || login.state !== state || login.until < Date.now())
      return this.leave(reply, app, 'expired')
    let grant
    try {
      grant = await oidc.finish(app, request.url.split('?')[1] ?? '', login)
    } catch (err) {
      console.error('Sign-in did not finish', (err as Error).name)
      return this.leave(reply, app, err instanceof KeycloakRefused ? 'expired' : 'unavailable')
    }
    try {
      const identity = admit(await findIdentity(db, settings.issuer, grant.subject), grant)
      const who = { school: identity.school, user: identity.login }
      const session = await scoped(db, who, (tx) =>
        openKeycloakSession(tx, grant, device(request.headers['user-agent'])),
      )
      await this.replace(request, app)
      setCookie(reply, app, sessionCookie(app), ticket(who.school, who.user, session).token)
    } catch (err) {
      // Do not leave a single sign-on session behind for someone who cannot come in.
      await oidc.logout(app, grant.refreshToken).catch(() => undefined)
      if (err instanceof NotAdmitted) return this.leave(reply, app, err.reason)
      console.error('Could not open a session', (err as Error).name)
      return this.leave(reply, app, 'unavailable')
    }
    const back = new URL(login.back, settings.apps[app]!.origin)
    if (actionStatus) back.searchParams.set('updated', actionStatus === 'success' ? '1' : '0')
    return reply.redirect(back.href, 303)
  }

  @Post('oidc/logout') @HttpCode(200) async logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    requireKeycloak()
    checkOrigin(request)
    const app = appOf(request)
    const { oidc, admin, settings } = provider()
    const cookie = readCookie(request, sessionCookie(app))
    setCookie(reply, app, sessionCookie(app), '', 0)
    let who
    try {
      who = actor('Bearer ' + cookie)
    } catch {
      return { ended: true, everywhere: true }
    }
    const session = who.session
    const [state, refreshToken] = await scoped(db, who, async (tx) => {
      const found = await tokenState(tx, session)
      const token = await refreshTokenOf(tx, session)
      if (found) await endSession(tx, session, session)
      return [found, token] as const
    })
    forget(session)
    if (!state) return { ended: true, everywhere: true }
    const [row] = await scoped(
      db,
      who,
      async (tx) =>
        (
          await tx.execute(
            sql`SELECT subject FROM campus.identities WHERE login=campus.user_ctx() AND issuer=${settings.issuer}`,
          )
        ).rows,
    )
    if (row) await endKeycloakSessions(db, settings.issuer, String(row.subject), state.sid)
    try {
      if (!refreshToken) throw new KeycloakRefused('no_refresh_token')
      await oidc.logout(app, refreshToken)
    } catch {
      // The refresh token may have just been renewed. The service account can still end the session.
      try {
        await admin.endSession(state.sid)
      } catch {
        return { ended: true, everywhere: false }
      }
    }
    return { ended: true, everywhere: true }
  }

  // Keycloak calls this when a single sign-on session ends anywhere. Its signature is the proof.
  @Post('oidc/backchannel') @HttpCode(200) async backchannel(
    @Body() body: { logout_token?: unknown } | undefined,
  ) {
    requireKeycloak()
    const { oidc, settings } = provider()
    if (typeof body?.logout_token !== 'string') throw new HttpException('invalid_request', 400)
    let message
    try {
      message = await oidc.logoutMessage(body.logout_token)
    } catch (err) {
      if (err instanceof KeycloakRefused) throw new HttpException('invalid_request', 400)
      throw unavailable()
    }
    await endKeycloakSessions(db, settings.issuer, message.subject, message.sid)
    return {}
  }

  // Password and two-step changes happen on Keycloak's own screens.
  private async action(request: FastifyRequest, app: KeycloakApp, action?: string) {
    if (action === 'password') return 'UPDATE_PASSWORD'
    if (action === 'two-step') return 'CONFIGURE_TOTP'
    if (action !== 'two-step-off') return
    const auth = 'Bearer ' + readCookie(request, sessionCookie(app))
    await keepFresh(actor(auth))
    const credential = await twoStepCredential(auth)
    return credential && 'delete_credential:' + credential
  }
  private leave(reply: FastifyReply, app: KeycloakApp, reason: string) {
    return reply.redirect(
      provider().settings.apps[app]!.origin + '/signed-out?reason=' + reason,
      303,
    )
  }
  // A second sign-in at the same address takes the place of the first.
  private async replace(request: FastifyRequest, app: KeycloakApp) {
    const cookie = readCookie(request, sessionCookie(app))
    if (!cookie) return
    try {
      const who = actor('Bearer ' + cookie)
      await scoped(db, who, (tx) => stopSession(tx, who.session, 'Signed in again'))
      forget(who.session)
    } catch {
      // The earlier cookie was already out of date.
    }
  }
}
