import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { createHash } from 'node:crypto'
import {
  appReturn,
  appSignIn,
  appToken,
  schoolCode,
  type AppSettings,
  type SchoolEntry,
} from '@campus/contracts'
import {
  admit,
  endSession,
  equal,
  findIdentity,
  findSchool,
  identityMode,
  KeycloakRefused,
  NotAdmitted,
  openKeycloakSession,
  openText,
  phonesReached,
  refreshTokenOf,
  sealText,
  tokenState,
} from '@campus/domain'
import { scoped } from '@campus/database'
import { actor, db, failure, ticket } from './session'
import { device } from './device'
import { spend, type Visitor } from './limits'
import { forget, provider, readCookie, setCookie } from './gate'

type Started = {
  state: string
  nonce: string
  verifier: string
  // From the app: where it was, which school it wants and the proof it will give at the end.
  app: string
  challenge: string
  school: string
  until: number
}
type Finished = { token: string; challenge: string; until: number }
const cookiePath = '/api/auth/app'
const cookieName = (state: string) => 'tc_app_' + state.slice(0, 16)
const signInSeconds = 1800
const codeSeconds = 120
const wrongCode = 'No school uses that code. Check it with the school office.'

// Codes that were exchanged. Each is also useless without the verifier and ends after two minutes.
const used = new Map<string, number>()
function takeOnce(code: string) {
  const now = Date.now()
  for (const [key, until] of used) if (until < now) used.delete(key)
  const key = createHash('sha256').update(code).digest('base64')
  if (used.has(key)) return false
  used.set(key, now + codeSeconds * 1000)
  return true
}

// The phone app: finding a school by its code, and signing in through the phone's own browser.
@Controller()
export class AppController {
  @Get('public/schools/:code') async find(
    @Req() req: Visitor,
    @Param('code') code: string,
  ): Promise<SchoolEntry> {
    // A whole school can share one address on its first day.
    spend(req, 'school-code', 600)
    const parsed = schoolCode.safeParse(code)
    const found = parsed.success
      ? await findSchool(db, parsed.data).catch((err) => failure(err))
      : undefined
    if (!found) throw new HttpException(wrongCode, 404)
    return { code: found.code, name: found.name, server: found.server }
  }
  @Get('public/app') settings(): AppSettings {
    return {
      signIn: identityMode() === 'keycloak' ? 'keycloak' : 'local',
      minimumVersion: process.env.TC_APP_MINIMUM_VERSION || '0.0.0',
      alerts: phonesReached(),
    }
  }

  // Opens in the phone's browser, never inside the app, so the app cannot see the password.
  @Get('auth/app/login') async login(@Res() reply: FastifyReply, @Query() query: unknown) {
    if (identityMode() !== 'keycloak')
      throw new HttpException('This demo uses the built-in sign-in.', 404)
    const wanted = appSignIn.safeParse(query)
    if (!wanted.success) throw new HttpException('Start again from the app.', 400)
    const { school: code, state, challenge } = wanted.data
    try {
      const school = await findSchool(db, code)
      if (!school?.school) return this.leave(reply, state, { error: 'unknown-school' })
      const begun = await provider().oidc.begin('mobile', {
        // A phone can be shared at home, so it always asks who is signing in.
        switchAccount: true,
        // The sign-in page adds this ending, so people type only their own part.
        hint: '@' + school.school,
      })
      const started: Started = {
        state: begun.state,
        nonce: begun.nonce,
        verifier: begun.verifier,
        app: state,
        challenge,
        school: school.school,
        until: Date.now() + signInSeconds * 1000,
      }
      const sealed = sealText('app-login', JSON.stringify(started))
      setCookie(reply, 'mobile', cookieName(begun.state), sealed, signInSeconds, cookiePath)
      return reply.redirect(begun.url, 302)
    } catch (err) {
      console.error('Could not start app sign-in', (err as Error).name)
      return this.leave(reply, state, { error: 'unavailable' })
    }
  }

  @Get('auth/app/callback') async callback(
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
    @Query('state') state?: string,
  ) {
    const name = cookieName(String(state ?? ''))
    const sealed = /^tc_app_[\w-]{16}$/.test(name) ? readCookie(request, name) : undefined
    const opened = sealed && openText('app-login', sealed)
    const started = opened ? (JSON.parse(opened) as Started) : undefined
    if (sealed) setCookie(reply, 'mobile', name, '', 0, cookiePath)
    if (!started || started.state !== state || started.until < Date.now())
      return this.leave(reply, started?.app ?? '', { error: 'expired' })
    const { oidc, settings } = provider()
    let grant
    try {
      grant = await oidc.finish('mobile', request.url.split('?')[1] ?? '', started)
    } catch (err) {
      console.error('App sign-in did not finish', (err as Error).name)
      const error = err instanceof KeycloakRefused ? 'expired' : 'unavailable'
      return this.leave(reply, started.app, { error })
    }
    try {
      const identity = admit(await findIdentity(db, settings.issuer, grant.subject), grant)
      if (identity.school !== started.school) throw new OtherSchool()
      const who = { school: identity.school, user: identity.login }
      const session = await scoped(db, who, (tx) =>
        openKeycloakSession(tx, grant, device(request.headers['user-agent']), 'Phone app'),
      )
      const done: Finished = {
        token: ticket(who.school, who.user, session, true).token,
        challenge: started.challenge,
        until: Date.now() + codeSeconds * 1000,
      }
      return this.leave(reply, started.app, { code: sealText('app-code', JSON.stringify(done)) })
    } catch (err) {
      await oidc.logout('mobile', grant.refreshToken).catch(() => undefined)
      if (err instanceof OtherSchool)
        return this.leave(reply, started.app, { error: 'other-school' })
      if (err instanceof NotAdmitted) return this.leave(reply, started.app, { error: err.reason })
      console.error('Could not open an app session', (err as Error).name)
      return this.leave(reply, started.app, { error: 'unavailable' })
    }
  }

  // Another app could catch the return address, but it does not know the verifier.
  @Post('auth/app/token') @HttpCode(200) token(@Req() req: Visitor, @Body() body: unknown) {
    spend(req, 'app-token', 600)
    const parsed = appToken.safeParse(body)
    const text = parsed.success && openText('app-code', parsed.data.code)
    const done = text ? (JSON.parse(text) as Finished) : undefined
    if (
      !parsed.success ||
      !done ||
      done.until < Date.now() ||
      !equal(
        done.challenge,
        createHash('sha256').update(parsed.data.verifier).digest('base64url'),
      ) ||
      !takeOnce(parsed.data.code)
    )
      throw new HttpException('This sign-in has expired. Start again.', 400)
    return { token: done.token }
  }

  @Post('auth/app/logout') @HttpCode(200) async logout(@Headers('authorization') auth: string) {
    const who = actor(auth)
    if (!who.app) throw new HttpException('Sign in again to renew your session.', 401)
    const local = identityMode() === 'local'
    try {
      const [state, refreshToken] = await scoped(db, who, async (tx) => {
        const found = local ? undefined : await tokenState(tx, who.session)
        const token = local ? undefined : await refreshTokenOf(tx, who.session)
        if (local || found) await endSession(tx, who.session, who.session)
        return [found, token] as const
      })
      forget(who.session)
      if (state) {
        const { oidc, admin } = provider()
        // The long session of the app, then the one that signing in left in the phone's browser.
        if (refreshToken) await oidc.logout('mobile', refreshToken).catch(() => undefined)
        await admin.endSession(state.sid).catch(() => undefined)
      }
    } catch (err) {
      failure(err)
    }
    return { ended: true }
  }

  private leave(reply: FastifyReply, state: string, result: { code?: string; error?: string }) {
    return reply.redirect(appReturn + '?' + new URLSearchParams({ state, ...result }), 303)
  }
}
class OtherSchool extends Error {}
