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
import { sessionChoice } from '@campus/contracts'
import {
  actOnCase,
  automation,
  decideDocument,
  documentFile,
  familyCase,
  familyPayment,
  finishActivation,
  hashPassword,
  identityMode,
  onboardingCase,
  onboardingDashboard,
  onboardingSettings,
  openLink,
  readActivation,
  sandboxPayment,
  saveFamilyDraft,
  saveOnboardingSettings,
  saveRequirement,
  startOnboardingFor,
  submitFamilyApplication,
  uploadFamilyDocument,
  verifyLink,
} from '@campus/domain'
import { sql } from '@campus/database'
import { run, runAs } from './session'
import { activateMember } from './accounts'

const sqlSetPassword = (hashed: string) => sql`SELECT campus.set_own_password(${hashed})`

// Families have no sign-in. Each address gets a small budget of attempts, as on the application form.
const budgets = new Map<string, { count: number; until: number }>()
type Request = { ip?: string; headers?: Record<string, unknown> }
function spend(req: Request, kind: string, limit: number) {
  const forwarded = String(req.headers?.['x-forwarded-for'] ?? '')
    .split(',')[0]
    .trim()
  const key = kind + ':' + (forwarded || req.ip || 'unknown')
  const now = Date.now()
  for (const [k, entry] of budgets) if (entry.until <= now) budgets.delete(k)
  const entry = budgets.get(key) ?? { count: 0, until: now + 600_000 }
  if (entry.count >= limit || budgets.size >= 5000)
    throw new HttpException('Too many attempts. Wait ten minutes and try again.', 429)
  entry.count++
  budgets.set(key, entry)
}
// The family's link or session is checked in the domain step, which then acts only on that case
// as the school's automation member.
const asSchool = (school: string) => {
  if (!sessionChoice.safeParse({ school }).success)
    throw new HttpException('Record not found for this school.', 404)
  return () => automation(school)
}

@Controller()
export class OnboardingController {
  @Get('onboarding') dashboard(@Headers('authorization') auth: string) {
    return run(auth, onboardingDashboard)
  }
  @Post('onboarding/start') start(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => startOnboardingFor(tx, body))
  }
  @Get('onboarding-settings') settings(@Headers('authorization') auth: string) {
    return run(auth, onboardingSettings)
  }
  @Post('onboarding-settings') saveSettings(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveOnboardingSettings(tx, body))
  }
  @Post('onboarding-settings/requirements') requirement(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveRequirement(tx, body))
  }
  @Get('onboarding/:id') detail(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => onboardingCase(tx, id))
  }
  @Post('onboarding/:id') act(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => actOnCase(tx, id, body))
  }
  @Post('onboarding/:id/documents/:doc') decide(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('doc') doc: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => decideDocument(tx, id, doc, body))
  }
  // Downloaded with the session header, never by a public address.
  @Get('onboarding/:id/documents/:doc/file') async file(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('doc') doc: string,
    @Res() res: { header: (k: string, v: string) => unknown; send: (b: Buffer) => unknown },
  ) {
    const f = await run(auth, (tx) => documentFile(tx, id, doc))
    res.header('Content-Type', f.kind)
    res.header('Content-Disposition', `attachment; filename="${f.name.replace(/[^\w. -]/g, '_')}"`)
    res.header('X-Content-Type-Options', 'nosniff')
    res.send(f.bytes)
  }

  @HttpCode(200) @Post('public/onboarding/:school/open') open(
    @Req() req: Request,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'onboarding-open', 20)
    return runAs(asSchool(school), (tx) => openLink(tx, school, body))
  }
  @HttpCode(200) @Post('public/onboarding/:school/verify') async verify(
    @Req() req: Request,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'onboarding-code', 30)
    const result = await runAs(asSchool(school), (tx) => verifyLink(tx, school, body))
    if ('wrong' in result)
      throw new HttpException('That code is not right. Check the message and try again.', 400)
    return result
  }
  @Get('public/onboarding/:school/case') view(
    @Param('school') school: string,
    @Headers('x-onboarding-session') session: string,
  ) {
    return runAs(asSchool(school), (tx) => familyCase(tx, school, session))
  }
  @HttpCode(200) @Post('public/onboarding/:school/draft') draft(
    @Param('school') school: string,
    @Headers('x-onboarding-session') session: string,
    @Body() body: unknown,
  ) {
    return runAs(asSchool(school), (tx) => saveFamilyDraft(tx, school, session, body))
  }
  @HttpCode(200) @Post('public/onboarding/:school/documents') upload(
    @Req() req: Request,
    @Param('school') school: string,
    @Headers('x-onboarding-session') session: string,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    spend(req, 'onboarding-upload', 60)
    return runAs(asSchool(school), (tx) => uploadFamilyDocument(tx, school, session, query, body))
  }
  @HttpCode(200) @Post('public/onboarding/:school/submit') submit(
    @Param('school') school: string,
    @Headers('x-onboarding-session') session: string,
    @Body() body: unknown,
  ) {
    return runAs(asSchool(school), (tx) => submitFamilyApplication(tx, school, session, body))
  }
  @HttpCode(200) @Post('public/onboarding/:school/pay') pay(
    @Param('school') school: string,
    @Headers('x-onboarding-session') session: string,
  ) {
    return runAs(asSchool(school), (tx) => familyPayment(tx, school, session))
  }
  @HttpCode(200) @Post('public/onboarding/:school/sandbox-pay') sandbox(
    @Req() req: Request,
    @Param('school') school: string,
    @Headers('x-onboarding-session') session: string,
    @Body() body: { outcome?: string },
  ) {
    spend(req, 'onboarding-pay', 20)
    const outcome = body?.outcome === 'failure' ? 'failure' : 'success'
    return runAs(asSchool(school), (tx) => sandboxPayment(tx, school, session, outcome))
  }
  @HttpCode(200) @Post('public/activate/:school') async activate(
    @Req() req: Request,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'activate', 20)
    const { login, password } = await runAs(asSchool(school), (tx) => readActivation(tx, body))
    if (identityMode() === 'keycloak') return activateMember(school, login, password)
    const hashed = await hashPassword(password)
    await runAs(
      () => ({ school, user: login }),
      (tx) => tx.execute(sqlSetPassword(hashed)),
    )
    await runAs(asSchool(school), (tx) => finishActivation(tx, login))
    return { login }
  }
}
