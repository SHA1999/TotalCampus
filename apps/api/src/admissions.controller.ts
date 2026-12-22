import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common'
import {
  create,
  edit,
  workspace,
  timeline,
  listLeads,
  leadSummary,
  leadOptions,
  leadTwin,
} from '@campus/domain'
import { run } from './session'

@Controller()
export class AdmissionsController {
  @Get('workspace') get(@Headers('authorization') auth: string) {
    return run(auth, workspace)
  }
  @Get('leads') leads(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => listLeads(tx, query))
  }
  @Get('leads/summary') summary(@Headers('authorization') auth: string) {
    return run(auth, leadSummary)
  }
  @Get('leads/options') options(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => leadOptions(tx, query))
  }
  // Sent as a body because a family's phone and email do not belong in an address.
  @Post('leads/twin') twin(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => leadTwin(tx, body))
  }
  @Post('enquiries') create(
    @Headers('authorization') auth: string,
    @Body() body: Parameters<typeof create>[1],
  ) {
    return run(auth, (tx) => create(tx, body))
  }
  @Patch('enquiries/:id') update(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: Parameters<typeof edit>[2],
  ) {
    return run(auth, (tx) => edit(tx, id, body))
  }
  @Get('enquiries/:id/activity') activity(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => timeline(tx, id))
  }
}
