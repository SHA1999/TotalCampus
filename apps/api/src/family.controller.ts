import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpException,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common'
import type { FastifyReply } from 'fastify'
import {
  detailsLink,
  familyCodeFinish,
  familyCodeStart,
  familyPassword,
  familyRecovery,
  schoolCode,
  sendSignIn,
  sessionChoice,
  type CodeSent,
  type DetailsCheck,
  type FamilyWays,
  type SignInDetails,
  type Slips,
} from '@campus/contracts'
import {
  automation,
  checkDetails,
  familyIdToken,
  familyKeys,
  familyAddress,
  findSchool,
  identityMode,
  makeSlips,
  newPassword,
  openDetails,
  returnDetails,
  sendSignInDetails,
  signInList,
  slipList,
  staffOnly,
  tooMany,
} from '@campus/domain'
import { log } from '@campus/monitoring'
import { actor, db, failure, run, runAs } from './session'
import { Budget, spend, type Visitor } from './limits'
import { familyPasswordRight, readyFamily } from './accounts'
import {
  askFamily,
  comeIn,
  familyCodeRight,
  findFamily,
  givePassword,
  leaveFamily,
  readAsked,
  redeem,
  sendFamilyCode,
  shownLogin,
} from './family'

const attempts = new Budget(900)
// Counted per name that was typed, so somebody else's mistakes never close the page for a school.
function brake(kind: string, school: string, who: string, max = 5) {
  const key = [kind, school, who].join(':')
  if (!attempts.take(key, max)) throw new HttpException(tooMany, 429)
  return () => attempts.release(key)
}
const asSchool = (school: string) => {
  if (!sessionChoice.safeParse({ school }).success)
    throw new HttpException('Record not found for this school.', 404)
  return () => automation(school)
}
const read = <T>(
  schema: { safeParse: (v: unknown) => { success: boolean; data?: T } },
  body: unknown,
  message: string,
) => {
  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new HttpException(message, 400)
  return parsed.data as T
}
const whoMessage = 'Enter your mobile number, email or Student ID.'
const codeMessage = 'Enter the six-digit code.'
const sentMessage =
  'If the school has this for a parent or student, a code is on its way by SMS or email. A student’s code goes to a parent.'
const wrongCode = () => new HttpException('That code is not correct or has expired.', 401)
const off = (what: string) =>
  new HttpException(`This school does not use ${what} for families.`, 403)

// Students and parents sign in here: with a mobile number, an email or a Student ID, and a password or
// a one-time code. With Keycloak, the answer goes back to Keycloak, which opens the session.
@Controller()
export class FamilyController {
  @Get('public/family/:school') async ways(@Param('school') school: string): Promise<FamilyWays> {
    const { ways } = await findFamily(school, '')
    return { ...ways, keycloak: identityMode() === 'keycloak' }
  }
  @Get('public/family/find/:code') async find(@Req() req: Visitor, @Param('code') code: string) {
    spend(req, 'school-code', 600)
    const parsed = schoolCode.safeParse(code)
    const found = parsed.success && (await findSchool(db, parsed.data).catch(failure))
    if (!found || !found.school)
      throw new HttpException('No school uses that code. Check it with the school office.', 404)
    return { school: found.school, name: found.name }
  }
  @HttpCode(200) @Post('public/family/:school/password') async password(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'family-password', 200)
    const { request, who, password } = read(
      familyPassword,
      body,
      'Enter your mobile number, email or Student ID, and your password.',
    )
    const asked = readAsked(request)
    const { ways, login } = await findFamily(school, who)
    if (!ways.password) throw off('passwords')
    const release = brake('password', school, login ?? who)
    if (!(await familyPasswordRight(school, login, password)))
      throw new HttpException(
        'That does not match. Check what you typed, or use Forgot password.',
        401,
      )
    release()
    await readyFamily(school, login!)
    return comeIn(asked, school, login!)
  }
  @HttpCode(200) @Post('public/family/:school/code') async code(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ): Promise<CodeSent> {
    const { who } = read(familyCodeStart, body, whoMessage)
    const { ways } = await findFamily(school, '')
    if (!ways.code) throw off('codes')
    return this.send(req, school, who, 'Sign in')
  }
  @HttpCode(200) @Post('public/family/:school/verify') async verify(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'family-verify', 200)
    const { request, who, code } = read(familyCodeFinish, body, codeMessage)
    const asked = readAsked(request)
    const { ways, login } = await findFamily(school, who)
    if (!ways.code) throw off('codes')
    const release = brake('verify', school, login ?? who)
    if (!login || !(await familyCodeRight(school, login, 'Sign in', code))) throw wrongCode()
    release()
    await readyFamily(school, login)
    return comeIn(asked, school, login)
  }
  // Works in both sign-in modes.
  @HttpCode(200) @Post('public/family/:school/recover') async recover(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ): Promise<CodeSent> {
    const { who } = read(familyCodeStart, body, whoMessage)
    const { ways } = await findFamily(school, '')
    if (!ways.password) throw off('passwords')
    return this.send(req, school, who, 'Password reset')
  }
  @HttpCode(200) @Post('public/family/:school/recover/finish') async recovered(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'family-verify', 200)
    const { who, code, password } = read(
      familyRecovery,
      body,
      'Enter the code and a password of at least 12 characters.',
    )
    const { ways, login } = await findFamily(school, who)
    if (!ways.password) throw off('passwords')
    const release = brake('recover', school, login ?? who)
    if (!login || !(await familyCodeRight(school, login, 'Password reset', code))) throw wrongCode()
    const made = password ?? newPassword()
    await givePassword(school, login, made, true)
    release()
    // A password the family chose is not sent back to them.
    return { login: shownLogin(school, login), password: password ? null : made }
  }

  // The one-time link to new sign-in details.
  @HttpCode(200) @Post('public/family/:school/details/check') check(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ): Promise<DetailsCheck> {
    spend(req, 'details', 60)
    return runAs(asSchool(school), (tx) => checkDetails(tx, body))
  }
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Post('public/family/:school/details')
  async details(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ): Promise<SignInDetails> {
    spend(req, 'details', 60)
    const input = read(detailsLink, body, 'Enter the last four digits of your mobile number.')
    const opened = await runAs(asSchool(school), (tx) => openDetails(tx, input))
    if (opened.wrong !== undefined)
      throw new HttpException(
        opened.wrong
          ? `Those are not the last four digits of the mobile number the school has. ${opened.wrong} ${opened.wrong === 1 ? 'try' : 'tries'} left.`
          : 'That was wrong five times, so this link is closed. Ask the school office for a new one.',
        opened.wrong ? 400 : 410,
      )
    const { people, ...rest } = opened.details
    const waiting = people.map((p) => p.login)
    try {
      for (const { login, password } of people) {
        await givePassword(school, login, password)
        waiting.shift()
      }
    } catch (err) {
      // Whoever has no password yet can open a link again.
      await runAs(asSchool(school), (tx) => returnDetails(tx, waiting))
      if (waiting.length === people.length) throw err
      log.error('Some sign-in details were not made', { count: waiting.length, err })
    }
    return {
      ...rest,
      people: people
        .filter((p) => !waiting.includes(p.login))
        .map((p) => ({ ...p, login: shownLogin(school, p.login) })),
    }
  }

  // For the school office.
  @Get('erp/sign-ins') list(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => signInList(tx, query))
  }
  @HttpCode(200) @Post('erp/sign-ins') issue(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => sendSignInDetails(tx, sendSignIn.parse(body).login))
  }

  @Get('erp/sign-in-slips') slips(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => slipList(tx, query))
  }
  // The passwords are in this answer only.
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Post('erp/sign-in-slips')
  async print(@Headers('authorization') auth: string, @Body() body: unknown): Promise<Slips> {
    const { school } = actor(auth)
    const { passwords, ...made } = await run(auth, (tx) => makeSlips(tx, school, body))
    try {
      // A few at a time. Each one takes the sign-in server a moment.
      const waiting = [...passwords]
      const work = async () => {
        for (let next = waiting.pop(); next; next = waiting.pop())
          await givePassword(school, next.login, next.password)
      }
      await Promise.all([work(), work(), work(), work()])
    } catch (err) {
      // Nobody has seen these slips, so all of them can be printed again.
      await runAs(asSchool(school), (tx) =>
        returnDetails(
          tx,
          passwords.map((p) => p.login),
        ),
      )
      throw err
    }
    return { ...made, address: familyAddress(school) }
  }

  // For Keycloak.
  @Get('auth/family/authorize') authorize(
    @Res() reply: FastifyReply,
    @Query() query: Record<string, string>,
  ) {
    return reply.redirect(askFamily(query), 302)
  }
  @Get('auth/family/staff') staff(@Res() reply: FastifyReply, @Query('request') request?: string) {
    return reply.redirect(leaveFamily(String(request ?? '')), 302)
  }
  @Get('auth/family/keys') keys() {
    return familyKeys()
  }
  @HttpCode(200) @Header('Cache-Control', 'no-store') @Post('auth/family/token') token(
    @Body() body: Record<string, string> | undefined,
  ) {
    const { subject, nonce, family } = redeem(body ?? {})
    return {
      // Keycloak expects one, and nothing accepts it.
      access_token: 'unused',
      token_type: 'Bearer',
      expires_in: 60,
      id_token: familyIdToken({
        iss: family.issuer,
        aud: family.clientId,
        sub: subject,
        ...(nonce ? { nonce } : {}),
      }),
    }
  }

  // The answer never says whether the school knows this name.
  private async send(
    req: Visitor,
    school: string,
    who: string,
    purpose: 'Sign in' | 'Password reset',
  ): Promise<CodeSent> {
    spend(req, 'family-code', 100)
    brake('send ' + purpose, school, who)
    const { login } = await findFamily(school, who)
    const work = login ? sendFamilyCode(school, login, purpose) : Promise.resolve(undefined)
    if (staffOnly()) {
      // Sending takes a moment that a stranger could measure, so nobody waits for it.
      work.catch((err) => log.error('Could not send a family code', { err }))
      return { message: sentMessage }
    }
    const preview = await work
    return { message: sentMessage, ...(preview ? { preview } : {}) }
  }
}
