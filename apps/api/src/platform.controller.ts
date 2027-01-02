import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common'
import {
  addSchool,
  cancelInvoice,
  identityMode,
  issueInvoice,
  payInvoice,
  platformActivity,
  platformInvoices,
  platformOverview,
  platformPlans,
  platformSchool,
  platformSettings,
  platformTeam,
  saveOperator,
  savePlan,
  savePlatformSettings,
  saveSchoolAccount,
  setSchoolState,
} from '@campus/domain'
import { openAdministrator, saveMember } from './accounts'
import { run } from './session'

// The owner portal of the company that runs CampusWeave. Every function checks its role itself.
@Controller('platform')
export class PlatformController {
  @Get() overview(@Headers('authorization') auth: string) {
    return run(auth, platformOverview)
  }
  @Get('schools/:id') school(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => platformSchool(tx, id))
  }
  @Post('schools') async add(@Headers('authorization') auth: string, @Body() body: unknown) {
    const added = await run(auth, (tx) => addSchool(tx, body))
    if (added.account && identityMode() === 'keycloak')
      await openAdministrator(added.school, added.account.login, added.account.password)
    return added
  }
  @Post('schools/:id') save(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveSchoolAccount(tx, id, body))
  }
  @Post('schools/:id/state') state(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => setSchoolState(tx, id, body))
  }
  @Get('plans') plans(@Headers('authorization') auth: string) {
    return run(auth, platformPlans)
  }
  @Post('plans') plan(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => savePlan(tx, body))
  }
  @Get('invoices') invoices(@Headers('authorization') auth: string) {
    return run(auth, platformInvoices)
  }
  @Post('invoices') issue(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => issueInvoice(tx, body))
  }
  @Post('invoices/:id/paid') paid(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => payInvoice(tx, id, body))
  }
  @Post('invoices/:id/cancel') cancel(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => cancelInvoice(tx, id))
  }
  @Get('team') team(@Headers('authorization') auth: string) {
    return run(auth, platformTeam)
  }
  @Post('team') async operator(
    @Headers('authorization') auth: string,
    @Body() body: { login: string; password: string },
  ) {
    const team = await run(auth, (tx) => saveOperator(tx, body))
    if (identityMode() === 'keycloak') await saveMember(auth, body.login, body.password)
    return team
  }
  @Get('activity') activity(
    @Headers('authorization') auth: string,
    @Query('before') before?: string,
  ) {
    return run(auth, (tx) => platformActivity(tx, before))
  }
  @Get('settings') settings(@Headers('authorization') auth: string) {
    return run(auth, platformSettings)
  }
  @Post('settings') saveSettings(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => savePlatformSettings(tx, body))
  }
}
