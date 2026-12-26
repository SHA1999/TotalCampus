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
} from '@nestjs/common'
import { sessionChoice, type GatewayName } from '@campus/contracts'
import {
  applyLateFees,
  collect,
  familyOrder,
  familyPayments,
  feeReport,
  handleGatewayEvent,
  openBills,
  connectGateway,
  disconnectGateway,
  gatewayNamed,
  paymentSettings,
  savePaymentSettings,
  refundOrder,
  sandboxCheckoutFor,
  settleOrder,
  staffOnly,
  startFamilyPayment,
  verifyCheckout,
} from '@campus/domain'
import { actor, failure, run, runAs } from './session'

type Hook = { rawBody: Buffer; headers: Record<string, string | string[] | undefined> }

// The school's owner account records payments that a parent or the gateway confirms.
const owner = (school: string) => () => ({ school, user: 'staff-' + school })

@Controller()
export class PaymentsController {
  @Get('erp/open-bills') open(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => openBills(tx, query))
  }
  @Post('erp/receipts') receipt(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => collect(tx, body))
  }
  @Post('erp/late-fees') late(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => applyLateFees(tx, body))
  }
  @Get('erp/fee-reports') report(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => feeReport(tx, query))
  }
  @Post('erp/payment-orders/:id/refund') refund(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => refundOrder(tx, id, body))
  }

  @Get('portal/payments') payments(@Headers('authorization') auth: string) {
    return run(auth, familyPayments)
  }
  @Post('portal/payments') pay(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => startFamilyPayment(tx, body))
  }
  @Post('portal/payments/:id/sandbox') sandbox(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => sandboxCheckoutFor(tx, id, body))
  }
  // Checkout's signature proves the payment, so the ledger posting can run as the school.
  @Post('portal/payments/:id/confirm') async confirm(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const order = await run(auth, (tx) => familyOrder(tx, id))
    const paid = await verifyCheckout(order, body).catch(failure)
    const outcome = await runAs(owner(order.school), (tx) =>
      settleOrder(tx, { gateway: order.gateway, order: order.gatewayOrder, ...paid }),
    )
    return { id, outcome }
  }

  // An administrator's own provider accounts, under School settings.
  @Get('payments/settings') settings(@Headers('authorization') auth: string) {
    return run(auth, paymentSettings)
  }
  @Post('payments/settings') save(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => savePaymentSettings(tx, body))
  }
  @Post('payments/connect') connect(@Headers('authorization') auth: string, @Body() body: unknown) {
    const { school } = actor(auth)
    return connectGateway((step) => run(auth, step), school, body).catch(failure)
  }
  @Post('payments/disconnect') disconnect(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => disconnectGateway(tx, actor(auth).school, body))
  }

  @HttpCode(200) @Post('hooks/:school/Razorpay') razorpay(
    @Param('school') school: string,
    @Req() req: Hook,
  ) {
    return this.hook(school, 'Razorpay', req)
  }
  @HttpCode(200) @Post('hooks/:school/Cashfree') cashfree(
    @Param('school') school: string,
    @Req() req: Hook,
  ) {
    return this.hook(school, 'Cashfree', req)
  }
  private hook(school: string, name: GatewayName, req: Hook) {
    if (!sessionChoice.safeParse({ school }).success) throw new HttpException('Unknown school', 404)
    // The demo's practice checkout stands in for Razorpay.
    const gateway =
      gatewayNamed(school, name) ??
      (name === 'Razorpay' && !staffOnly() ? gatewayNamed(school, 'Sandbox') : undefined)
    if (!gateway) throw new HttpException('No payment provider is set up here.', 404)
    const signed = req.rawBody && gateway.readWebhook(req.rawBody, req.headers)
    if (!signed) throw new HttpException('Invalid signature', 403)
    return runAs(owner(school), (tx) =>
      handleGatewayEvent(tx, gateway.name, signed.id, signed.event),
    )
  }
}
