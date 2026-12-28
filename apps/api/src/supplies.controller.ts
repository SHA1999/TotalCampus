import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common'
import {
  addAsset,
  addPreviousBill,
  addSupplierBill,
  assets,
  cancelSupplierBill,
  closeOrder,
  countStock,
  disposeAsset,
  issueStock,
  paySupplier,
  placeOrder,
  postDepreciation,
  purchasing,
  reverseSupplierPayment,
  saveAsset,
  saveStockItem,
  saveSupplier,
  stock,
  stockHistory,
  supplierBill,
  undoDepreciation,
  undoDisposal,
  undoStock,
} from '@campus/domain'
import { run } from './session'

@Controller('erp')
export class SuppliesController {
  @Get('purchasing') purchasing(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => purchasing(tx, query))
  }
  @Post('suppliers') supplier(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveSupplier(tx, body))
  }
  @Post('orders') order(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => placeOrder(tx, body))
  }
  @Post('orders/:id/close') close(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => closeOrder(tx, id))
  }
  @Post('supplier-bills/previous') previousBill(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => addPreviousBill(tx, body))
  }
  @Post('supplier-bills') addBill(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => addSupplierBill(tx, body))
  }
  @Get('supplier-bills/:id') bill(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => supplierBill(tx, id))
  }
  @Post('supplier-bills/:id/pay') pay(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => paySupplier(tx, id, body))
  }
  @Post('supplier-bills/:id/cancel') cancel(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => cancelSupplierBill(tx, id, body))
  }
  @Post('supplier-payments/:id/reverse') reversePayment(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => reverseSupplierPayment(tx, id, body))
  }
  @Get('stock') stock(@Headers('authorization') auth: string) {
    return run(auth, (tx) => stock(tx))
  }
  @Post('stock') item(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveStockItem(tx, body))
  }
  @Get('stock/:id') history(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => stockHistory(tx, id))
  }
  @Post('stock/:id/issue') issue(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => issueStock(tx, id, body))
  }
  @Post('stock/:id/count') count(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => countStock(tx, id, body))
  }
  @Post('stock-entries/:id/undo') undoStock(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => undoStock(tx, id, body))
  }
  @Get('assets') assets(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => assets(tx, query))
  }
  @Post('assets') addAsset(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => addAsset(tx, body))
  }
  @Post('assets/:id') saveAsset(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveAsset(tx, id, body))
  }
  @Post('assets/:id/dispose') dispose(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => disposeAsset(tx, id, body))
  }
  @Post('assets/:id/restore') restore(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => undoDisposal(tx, id, body))
  }
  @Post('depreciation') depreciate(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => postDepreciation(tx, body))
  }
  @Post('depreciation/:id/reverse') undoDepreciation(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => undoDepreciation(tx, id, body))
  }
}
