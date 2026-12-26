import {
  Body,
  Controller,
  Get,
  Headers,
  HttpException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common'
import {
  sessionChoice,
  credentials,
  twoStepLogin,
  mobileStart,
  mobileFinish,
  resetStart,
  resetFinish,
  passwordChange,
  recoveryPhoneChange,
  passwordCheck,
  twoStepEnable,
  accountChange,
  login as loginName,
  familyWho,
  type CodeSent,
  type SignInResult,
} from '@campus/contracts'
import { scoped, sql } from '@campus/database'
import {
  staffOnly,
  findSchool,
  localSchools,
  demoSelector,
  tooMany,
  passwordSignIn,
  twoStepSignIn,
  openSession,
  issueCode,
  consumeCode,
  codeTarget,
  hashPassword,
  passwordAllowed,
  resetPassword,
  securityOverview,
  endSession,
  endOtherSessions,
  changePassword,
  changeRecoveryPhone,
  startTwoStep,
  enableTwoStep,
  disableTwoStep,
  securityAdmin,
  secureAccount,
  auditTrail,
  downloadAudit,
  audit,
  identityMode,
} from '@campus/domain'
import { db, ticket, actor, run, challenge, readChallenge, failure } from './session'
import { device } from './device'
import { Budget, senderOf, type Visitor } from './limits'
import { LocalOnly } from './localOnly'
import { familyCodeRight, findFamily, sendFamilyCode } from './family'
import {
  accountList,
  auditWithKeycloak,
  endOneSession,
  endOthers,
  keycloakOverview,
  secureMember,
} from './accounts'

// A per-process brake in front of the database lockout. Unknown logins are slowed the same way.
const attempts = new Budget(900)
function brake(key: string, max = 5) {
  if (!attempts.take(key, max)) throw new HttpException(tooMany, 429)
}
const release = (key: string) => attempts.release(key)
// Re-entering the current password is braked per login and released once it succeeds.
async function confirming<T>(auth: string, work: () => Promise<T>) {
  const me = actor(auth)
  const key = 'confirm:' + me.school + ':' + me.user
  brake(key)
  const result = await work()
  release(key)
  return result
}

const invalidLogin = () => new HttpException('Invalid login or password.', 401)
const wrongCode = () => new HttpException('That code is not correct or has expired.', 401)
const whoMessage = 'Enter a mobile number, email or Student ID.'
const codesOff = () => new HttpException('This school does not use codes for families.', 403)

@Controller()
export class AuthController {
  @Get('health') health() {
    const mode = identityMode() === 'keycloak' ? 'keycloak' : staffOnly() ? 'staff' : 'demo'
    return { service: 'campus-api', mode, demo: demoSelector() }
  }
  // For the offline sign-in form on this computer. Keycloak mode has no list of schools.
  @UseGuards(LocalOnly)
  @Get('demo/schools')
  schools() {
    return localSchools()
  }
  @UseGuards(LocalOnly)
  @Post('demo')
  async demo(@Body() body: unknown, @Headers('user-agent') agent?: string) {
    if (!demoSelector()) throw new HttpException('Staff sign-in required.', 403)
    const result = sessionChoice.safeParse(body)
    if (!result.success) throw new HttpException('Unknown demo school.', 400)
    const school = result.data.school
    const user = 'staff-' + school
    if (!localSchools().some((s) => s.id === school))
      throw new HttpException('Unknown demo school.', 400)
    try {
      const opened = await scoped(db, { school, user }, (tx) =>
        openSession(tx, 'Demo', device(agent)),
      )
      return ticket(school, user, opened)
    } catch (err) {
      failure(err)
    }
  }
  @UseGuards(LocalOnly)
  @Post('login')
  async signin(
    @Body() body: unknown,
    @Headers('user-agent') agent?: string,
  ): Promise<SignInResult> {
    const parsed = credentials.safeParse(body)
    if (!parsed.success) throw invalidLogin()
    const { code, login: typed, password, app } = parsed.data
    const school = parsed.data.school ?? (await findSchool(db, code!))?.school
    if (!school) throw invalidLogin()
    // A family can type a mobile number or email. Everyone else types a username.
    const user = loginName.safeParse(typed).success
      ? typed
      : (await findFamily(school, familyWho.safeParse(typed).data ?? '')).login
    if (!user) {
      brake('login:' + school + ':' + typed)
      throw invalidLogin()
    }
    const key = 'login:' + school + ':' + user
    brake(key)
    let result
    try {
      result = await scoped(db, { school, user }, async (tx) => {
        const check = await passwordSignIn(tx, password)
        if (!check.ok) return check
        if (!(await passwordAllowed(tx))) return { ok: false as const, locked: false }
        if (check.twoStep)
          return { ok: true as const, challenge: challenge(school, user, check.revision) }
        return {
          ok: true as const,
          opened: await openSession(tx, app ? 'Phone app' : 'Password', device(agent)),
        }
      })
    } catch (err) {
      failure(err)
    }
    if (!result.ok) throw result.locked ? new HttpException(tooMany, 429) : invalidLogin()
    if (result.challenge) return { challenge: result.challenge }
    release(key)
    return ticket(school, user, result.opened!, app)
  }
  @UseGuards(LocalOnly)
  @Post('login/code')
  async code(@Body() body: unknown, @Headers('user-agent') agent?: string) {
    const parsed = twoStepLogin.safeParse(body)
    if (!parsed.success)
      throw new HttpException('Enter the six-digit code or a recovery code.', 400)
    const { school, user, revision } = readChallenge(parsed.data.challenge)
    const key = 'code:' + school + ':' + user
    brake(key)
    let opened
    try {
      opened = await scoped(db, { school, user }, async (tx) => {
        const [row] = (await tx.execute(sql`SELECT revision FROM campus.memberships`)).rows
        if (Number(row?.revision) !== revision) return undefined
        if (!(await twoStepSignIn(tx, parsed.data.code))) return undefined
        return openSession(tx, 'Password and code', device(agent))
      })
    } catch (err) {
      failure(err)
    }
    if (!opened) throw new HttpException('That code is not correct. Try the newest code.', 401)
    release(key)
    release('login:' + school + ':' + user)
    return ticket(school, user, opened)
  }
  @UseGuards(LocalOnly)
  @Post('login/mobile')
  async mobile(@Body() body: unknown): Promise<CodeSent> {
    const parsed = mobileStart.safeParse(body)
    if (!parsed.success) throw new HttpException(whoMessage, 400)
    const { school, who } = parsed.data
    brake('mobile:' + school + ':' + who)
    const { ways, login } = await findFamily(school, who)
    if (!ways.code) throw codesOff()
    const preview = login && (await sendFamilyCode(school, login, 'Sign in'))
    return {
      message:
        'If the school has this for a parent or student, a code is on its way by SMS or email.',
      ...(preview ? { preview } : {}),
    }
  }
  @UseGuards(LocalOnly)
  @Post('login/mobile/verify')
  async verify(@Body() body: unknown, @Headers('user-agent') agent?: string) {
    const parsed = mobileFinish.safeParse(body)
    if (!parsed.success) throw new HttpException('Enter the six-digit code.', 400)
    const { school, who, code } = parsed.data
    const { ways, login: user } = await findFamily(school, who)
    if (!ways.code) throw codesOff()
    const key = 'mobile-code:' + school + ':' + (user ?? who)
    brake(key)
    let found
    if (user && (await familyCodeRight(school, user, 'Sign in', code)))
      try {
        const opened = await scoped(db, { school, user }, (tx) =>
          openSession(tx, 'Mobile code', device(agent)),
        )
        found = { user, opened }
      } catch (err) {
        failure(err)
      }
    if (!found) throw wrongCode()
    release(key)
    return ticket(school, found.user, found.opened)
  }
  @UseGuards(LocalOnly)
  @Post('password/reset')
  async reset(@Body() body: unknown): Promise<CodeSent> {
    const parsed = resetStart.safeParse(body)
    if (!parsed.success) throw new HttpException('Choose a school and enter your username.', 400)
    const { school, login: user } = parsed.data
    brake('reset:' + school + ':' + user)
    try {
      const preview = await scoped(db, { school, user }, async (tx) => {
        const to = await codeTarget(tx)
        if (to) return issueCode(tx, school, user, 'Password reset', to)
        await audit(tx, 'Sign-in', 'Reset not sent', { reason: 'No recovery mobile' })
      })
      return {
        message:
          'If the school can reach you by SMS or email, a reset code is on its way. Otherwise ask a school administrator to set a new password.',
        ...(preview ? { preview } : {}),
      }
    } catch (err) {
      failure(err)
    }
  }
  @UseGuards(LocalOnly)
  @Post('password/reset/finish')
  async finish(@Body() body: unknown) {
    const parsed = resetFinish.safeParse(body)
    if (!parsed.success)
      throw new HttpException('Enter the code and a password of at least 12 characters.', 400)
    const { school, login: user, code, password } = parsed.data
    const key = 'reset-code:' + school + ':' + user
    brake(key)
    let done
    try {
      done = await scoped(db, { school, user }, async (tx) => {
        const to = await codeTarget(tx)
        if (!to || !(await consumeCode(tx, school, user, 'Password reset', to, code))) return false
        await resetPassword(tx, await hashPassword(password))
        return true
      })
    } catch (err) {
      failure(err)
    }
    if (!done) throw wrongCode()
    release(key)
    release('login:' + school + ':' + user)
    return { reset: true }
  }

  // Signed in.
  @Get('auth/security') security(@Headers('authorization') auth: string) {
    if (identityMode() === 'keycloak') return keycloakOverview(auth)
    return run(auth, (tx) => securityOverview(tx, actor(auth).session))
  }
  @UseGuards(LocalOnly)
  @Post('auth/logout')
  logout(@Headers('authorization') auth: string) {
    const { session } = actor(auth)
    return run(auth, (tx) => endSession(tx, session, session))
  }
  @Post('auth/sessions/:id/end') end(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    if (!/^[0-9a-f-]{36}$/.test(id))
      throw new HttpException('Record not found for this school.', 404)
    if (identityMode() === 'keycloak') return endOneSession(auth, id)
    return run(auth, (tx) => endSession(tx, id, actor(auth).session))
  }
  @Post('auth/sessions/end-others') others(@Headers('authorization') auth: string) {
    if (identityMode() === 'keycloak') return endOthers(auth)
    return run(auth, (tx) => endOtherSessions(tx, actor(auth).session))
  }
  @UseGuards(LocalOnly)
  @Post('auth/password')
  async password(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
    @Headers('user-agent') agent?: string,
  ) {
    const me = actor(auth)
    const opened = await confirming(auth, () =>
      run(auth, async (tx) => {
        const input = passwordChange.parse(body)
        await changePassword(tx, input.current, input.password)
        return openSession(tx, 'Password', device(agent))
      }),
    )
    return ticket(me.school, me.user, opened)
  }
  @UseGuards(LocalOnly)
  @Post('auth/recovery-phone')
  recovery(@Headers('authorization') auth: string, @Body() body: unknown) {
    return confirming(auth, () =>
      run(auth, async (tx) => {
        const input = recoveryPhoneChange.parse(body)
        await changeRecoveryPhone(tx, input.current, input.phone)
        return { saved: true }
      }),
    )
  }
  @UseGuards(LocalOnly)
  @Post('auth/two-step/setup')
  setup(@Headers('authorization') auth: string, @Body() body: unknown) {
    const me = actor(auth)
    return confirming(auth, () =>
      run(auth, (tx) =>
        startTwoStep(tx, passwordCheck.parse(body).current, me.user + '@' + me.school),
      ),
    )
  }
  @UseGuards(LocalOnly)
  @Post('auth/two-step/enable')
  enable(@Headers('authorization') auth: string, @Body() body: unknown) {
    return confirming(auth, () =>
      run(auth, (tx) => enableTwoStep(tx, twoStepEnable.parse(body).code)),
    )
  }
  @UseGuards(LocalOnly)
  @Post('auth/two-step/disable')
  disable(@Headers('authorization') auth: string, @Body() body: unknown) {
    return confirming(auth, () =>
      run(auth, (tx) => disableTwoStep(tx, passwordCheck.parse(body).current)),
    )
  }
  @Get('auth/admin') admin(@Headers('authorization') auth: string) {
    if (identityMode() === 'keycloak') return accountList(auth)
    return run(auth, (tx) => securityAdmin(tx, actor(auth).session))
  }
  @Post('auth/accounts/:login') account(
    @Headers('authorization') auth: string,
    @Param('login') login: string,
    @Body() body: unknown,
  ) {
    if (!loginName.safeParse(login).success)
      throw new HttpException('Record not found for this school.', 404)
    const parsed = accountChange.safeParse(body)
    if (!parsed.success)
      throw new HttpException('This account change is not available. Refresh and try again.', 400)
    if (identityMode() === 'keycloak') return secureMember(auth, login, parsed.data.change)
    return run(auth, (tx) => secureAccount(tx, login, parsed.data.change))
  }
  @Get('auth/audit') audit(@Headers('authorization') auth: string, @Query() query: unknown) {
    if (identityMode() === 'keycloak') return auditWithKeycloak(auth, query)
    return run(auth, (tx) => auditTrail(tx, query))
  }
  @Post('auth/audit/download') auditCsv(
    @Req() req: Visitor,
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => downloadAudit(tx, body, senderOf(req)))
  }
}
