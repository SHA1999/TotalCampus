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
import { sessionChoice } from '@campus/contracts'
import {
  applyLateFees,
  collect,
  familyOrder,
  familyPayments,
  feeReport,
  handleGatewayEvent,
  openBills,
  paymentGateway,
  refundOrder,
  sandboxCheckoutFor,
  settleOrder,
  startFamilyPayment,
  verifyCheckout,
} from '@campus/domain'
import { run, runAs } from './session'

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
    const gateway = paymentGateway()
    if (order.gateway !== gateway.name)
      throw new HttpException('This order was made with another gateway.', 409)
    let payment: string
    try {
      payment = verifyCheckout(order.gatewayOrder, body, gateway)
    } catch {
      throw new HttpException('The payment could not be verified.', 400)
    }
    const outcome = await runAs(owner(order.school), (tx) =>
      settleOrder(tx, { gateway: gateway.name, order: order.gatewayOrder, payment }),
    )
    return { id, outcome }
  }

  @HttpCode(200) @Post('hooks/:school/Razorpay') hook(
    @Param('school') school: string,
    @Headers('x-razorpay-signature') signature: string,
    @Headers('x-razorpay-event-id') eventId: string,
    @Req() req: { rawBody: Buffer },
    @Body() body: unknown,
  ) {
    if (!sessionChoice.safeParse({ school }).success) throw new HttpException('Unknown school', 404)
    const gateway = paymentGateway()
    if (!req.rawBody || !gateway.verifyWebhook(req.rawBody, signature || ''))
      throw new HttpException('Invalid signature', 403)
    return runAs(owner(school), (tx) =>
      handleGatewayEvent(tx, gateway.name, eventId || '', body as never),
    )
  }
}
