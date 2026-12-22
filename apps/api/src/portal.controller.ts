import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common'
import {
  cancelFamilyLeave,
  family,
  familyRecord,
  portalLogins,
  requestFamilyLeave,
} from '@campus/domain'
import { run } from './session'

@Controller()
export class PortalController {
  @Get('portal') home(@Headers('authorization') auth: string) {
    return run(auth, family)
  }
  @Get('portal/students/:id') record(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => familyRecord(tx, id))
  }
  @Post('portal/students/:id/leave') request(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => requestFamilyLeave(tx, id, body))
  }
  @Post('portal/students/:id/leave/:leave/cancel') cancel(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('leave') leave: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => cancelFamilyLeave(tx, id, leave, body))
  }
  @Get('erp/portal-logins') logins(
    @Headers('authorization') auth: string,
    @Query() query: unknown,
  ) {
    return run(auth, (tx) => portalLogins(tx, query))
  }
}
