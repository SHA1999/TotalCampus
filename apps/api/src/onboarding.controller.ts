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
  addCaseDocument,
  automation,
  decideDocument,
  documentFile,
  familyCase,
  familyPayment,
  lookUpFamily,
  onboardingCase,
  onboardingDashboard,
  onboardingSettings,
  openEnquiryLink,
  openLink,
  startApplication,
  paidOrder,
  sandboxPayment,
  saveFamilyDraft,
  saveOnboardingSettings,
  saveRequirement,
  startOnboardingFor,
  admitWalkIn,
  submitFamilyApplication,
  uploadFamilyDocument,
  settleOrder,
  verifyCheckout,
  verifyLink,
} from '@campus/domain'
import { failure, run, runAs } from './session'
import { spend, type Visitor } from './limits'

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
  @Post('onboarding/walk-in') walkIn(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => admitWalkIn(tx, body))
  }
  // Whose mobile number this is, while staff type it. Sent in the body, so no number is in a log.
  @Post('families/find') @HttpCode(200) family(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => lookUpFamily(tx, body))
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
  @HttpCode(200) @Post('onboarding/:id/documents') add(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => addCaseDocument(tx, id, query, body))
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

  // The button in the reply to an enquiry.
  @HttpCode(200) @Post('public/enquiry/:school/open') enquiry(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'enquiry-open', 30)
    return runAs(asSchool(school), (tx) => openEnquiryLink(tx, school, body))
  }
  @HttpCode(200) @Post('public/enquiry/:school/start') begin(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'enquiry-start', 10)
    return runAs(asSchool(school), (tx) => startApplication(tx, school, body))
  }
  @HttpCode(200) @Post('public/onboarding/:school/open') open(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'onboarding-open', 20)
    return runAs(asSchool(school), (tx) => openLink(tx, school, body))
  }
  @HttpCode(200) @Post('public/onboarding/:school/verify') async verify(
    @Req() req: Visitor,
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
    @Req() req: Visitor,
    @Param('school') school: string,
    @Headers('x-onboarding-session') session: string,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    // The office attaches papers for one family after another from the same address.
    spend(req, 'onboarding-upload', 200)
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
  // Asks for the provider's own proof, so the case also moves on when the provider's message is late.
  @HttpCode(200) @Post('public/onboarding/:school/confirm') async confirm(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Headers('x-onboarding-session') session: string,
    @Body() body: unknown,
  ) {
    spend(req, 'onboarding-pay', 20)
    const order = await runAs(asSchool(school), (tx) => paidOrder(tx, school, session))
    const paid = await verifyCheckout(order, body).catch(failure)
    await runAs(asSchool(school), (tx) =>
      settleOrder(tx, { gateway: order.gateway, order: order.gatewayOrder, ...paid }),
    )
    return { ok: true }
  }
  @HttpCode(200) @Post('public/onboarding/:school/sandbox-pay') sandbox(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Headers('x-onboarding-session') session: string,
    @Body() body: { outcome?: string },
  ) {
    spend(req, 'onboarding-pay', 20)
    const outcome = body?.outcome === 'failure' ? 'failure' : 'success'
    return runAs(asSchool(school), (tx) => sandboxPayment(tx, school, session, outcome))
  }
}
