import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common'
import {
  billService,
  currentNotices,
  endPlace,
  givePlace,
  noticeList,
  saveNotice,
  saveService,
  servicePupils,
  services,
} from '@campus/domain'
import { run } from './session'

@Controller()
export class ServicesController {
  @Get('erp/services/:kind') list(
    @Headers('authorization') auth: string,
    @Param('kind') kind: string,
    @Query() query: unknown,
  ) {
    return run(auth, (tx) => services(tx, kind, query))
  }
  @Get('erp/services/:kind/students') pupils(
    @Headers('authorization') auth: string,
    @Param('kind') kind: string,
    @Query() query: unknown,
  ) {
    return run(auth, (tx) => servicePupils(tx, kind, query))
  }
  @Post('erp/services') save(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveService(tx, body))
  }
  @Post('erp/services/:id/places') give(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => givePlace(tx, id, body))
  }
  @Post('erp/places/:id/end') end(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => endPlace(tx, id, body))
  }
  @Post('erp/services/:kind/bill') bill(
    @Headers('authorization') auth: string,
    @Param('kind') kind: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => billService(tx, kind, body))
  }
  @Get('erp/notices') notices(@Headers('authorization') auth: string) {
    return run(auth, (tx) => noticeList(tx))
  }
  @Post('erp/notices') publish(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveNotice(tx, body))
  }
  @Get('notices') current(@Headers('authorization') auth: string) {
    return run(auth, (tx) => currentNotices(tx))
  }
}
