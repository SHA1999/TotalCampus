import { Body, Controller, Get, Headers, Param, Post, Query, Req, Res } from '@nestjs/common'
import {
  cancelPayroll,
  decideStaffLeave,
  downloadStaffReport,
  finalisePayroll,
  hrToday,
  myStaffRecord,
  payPayroll,
  payroll,
  payRuns,
  postPayroll,
  removeStaffDocument,
  removeStaffMove,
  requestStaffLeave,
  saveEmployee,
  saveLeaveType,
  savePayDetails,
  saveSalary,
  saveStaffBackground,
  saveStaffDetails,
  saveStaffDocument,
  saveStaffFile,
  saveStaffMove,
  saveStaffRegister,
  showPayDetails,
  staffCards,
  staffDirectory,
  staffFile,
  staffLeaveList,
  staffProfile,
  staffRegister,
  staffReport,
  undoPayroll,
} from '@campus/domain'
import { senderOf, type Visitor } from './limits'
import { run } from './session'

@Controller('hrms')
export class StaffController {
  @Get('staff') staff(@Headers('authorization') auth: string) {
    return run(auth, (tx) => staffDirectory(tx))
  }
  @Post('staff') save(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveEmployee(tx, body))
  }
  @Get('today') today(@Headers('authorization') auth: string) {
    return run(auth, (tx) => hrToday(tx))
  }
  @Get('staff/cards') cards(@Headers('authorization') auth: string) {
    return run(auth, (tx) => staffCards(tx))
  }
  @Get('staff/:id') profile(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => staffProfile(tx, id))
  }
  @Post('staff/:id/details') details(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveStaffDetails(tx, id, body))
  }
  @Post('staff/:id/pay-details') payDetails(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => savePayDetails(tx, id, body))
  }
  // A POST, because each look is written in the audit log.
  @Post('staff/:id/pay-details/show') showPay(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => showPayDetails(tx, id))
  }
  @Post('staff/:id/background') background(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveStaffBackground(tx, id, body))
  }
  @Post('staff/:id/moves') move(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveStaffMove(tx, id, body))
  }
  @Post('staff/:id/moves/:move/remove') removeMove(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('move') move: string,
  ) {
    return run(auth, (tx) => removeStaffMove(tx, id, move))
  }
  @Post('staff/:id/documents') document(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveStaffDocument(tx, id, body))
  }
  @Post('staff/:id/documents/:doc/remove') removeDocument(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('doc') doc: string,
  ) {
    return run(auth, (tx) => removeStaffDocument(tx, id, doc))
  }
  @Post('staff/:id/documents/:doc/file') addFile(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('doc') doc: string,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveStaffFile(tx, id, doc, query, body))
  }
  // Downloaded with the session header, never by a public address.
  @Get('staff/:id/documents/:doc/file') async file(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('doc') doc: string,
    @Res() res: { header: (k: string, v: string) => unknown; send: (b: Buffer) => unknown },
  ) {
    const f = await run(auth, (tx) => staffFile(tx, id, doc))
    res.header('Content-Type', f.kind)
    res.header('Content-Disposition', `attachment; filename="${f.name.replace(/[^\w. -]/g, '_')}"`)
    res.header('X-Content-Type-Options', 'nosniff')
    res.send(f.content)
  }
  @Get('reports') report(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => staffReport(tx, query))
  }
  @Post('reports/download') download(
    @Req() req: Visitor,
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => downloadStaffReport(tx, body, senderOf(req)))
  }
  @Get('me') me(@Headers('authorization') auth: string) {
    return run(auth, (tx) => myStaffRecord(tx))
  }
  @Post('leave-types') type(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveLeaveType(tx, body))
  }
  @Get('leave') leave(@Headers('authorization') auth: string) {
    return run(auth, (tx) => staffLeaveList(tx))
  }
  @Post('leave') request(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => requestStaffLeave(tx, body))
  }
  @Post('leave/:id') decide(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => decideStaffLeave(tx, id, body))
  }
  @Get('attendance') register(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => staffRegister(tx, query))
  }
  @Post('attendance/:day') mark(
    @Headers('authorization') auth: string,
    @Param('day') day: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveStaffRegister(tx, day, body))
  }
  @Get('payroll') payroll(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => payroll(tx, query))
  }
  @Post('payroll') finalise(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => finalisePayroll(tx, body))
  }
  @Post('payroll/:id/cancel') cancel(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => cancelPayroll(tx, id))
  }
  @Post('salaries') salary(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveSalary(tx, body))
  }
}

@Controller('erp/payroll')
export class PayrollAccountsController {
  @Get() runs(@Headers('authorization') auth: string) {
    return run(auth, (tx) => payRuns(tx))
  }
  @Post(':id/post') post(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => postPayroll(tx, id, body))
  }
  @Post(':id/pay') pay(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => payPayroll(tx, id, body))
  }
  @Post(':id/reverse') undo(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => undoPayroll(tx, id, body))
  }
}
