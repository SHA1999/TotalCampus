import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common'
import {
  addFeePlan,
  addPreviousDue,
  billDetail,
  billing,
  cancelBill,
  changeAccount,
  changeFeePlan,
  closeYear,
  issuePlan,
  journal,
  ledger,
  postJournal,
  remindFees,
  reverseJournal,
  reversePayment,
  setTerms,
  settle,
  studentFees,
  termFees,
} from '@campus/domain'
import { run } from './session'

@Controller('erp')
export class FinanceController {
  @Get('ledger') ledger(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => ledger(tx, query))
  }
  @Get('journal') journal(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => journal(tx, query))
  }
  @Post('journal') post(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => postJournal(tx, body))
  }
  @Post('journal/:id/reverse') reverse(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => reverseJournal(tx, id, body))
  }
  @Post('accounts') account(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => changeAccount(tx, body))
  }
  @Post('fiscal-years/:year/close') close(
    @Headers('authorization') auth: string,
    @Param('year') year: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => closeYear(tx, year, body))
  }
  @Get('billing') billing(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => billing(tx, query))
  }
  @Post('fee-plans') plan(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => addFeePlan(tx, body))
  }
  @Post('fee-plans/:id') changePlan(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => changeFeePlan(tx, id, body))
  }
  @Post('fee-plans/:id/issue') issue(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => issuePlan(tx, id, body))
  }
  @Get('fee-plans/:id/terms') terms(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => termFees(tx, id))
  }
  @Post('fee-plans/:id/terms') setTerms(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => setTerms(tx, id, body))
  }
  @Post('fee-reminders') remind(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => remindFees(tx, body))
  }
  @Get('students/:id/fees') studentFees(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => studentFees(tx, id))
  }
  @Post('previous-dues') previousDue(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => addPreviousDue(tx, body))
  }
  @Get('bills/:id') bill(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => billDetail(tx, id))
  }
  @Post('bills/:id/payments') pay(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => settle(tx, id, body))
  }
  @Post('bills/:id/cancel') cancel(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => cancelBill(tx, id, body))
  }
  @Post('payments/:id/reverse') undo(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => reversePayment(tx, id, body))
  }
}
