import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common'
import {
  handOver,
  listGoodsBills,
  saveProduct,
  sellGoods,
  shop,
  shopStudents,
  takeBack,
} from '@campus/domain'
import { run } from './session'

@Controller('erp')
export class ShopController {
  @Get('shop') shop(@Headers('authorization') auth: string) {
    return run(auth, (tx) => shop(tx))
  }
  @Get('shop/bills') bills(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => listGoodsBills(tx, query))
  }
  @Get('shop/students') students(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => shopStudents(tx, query))
  }
  @Post('shop/products') product(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveProduct(tx, body))
  }
  @Post('shop/sales') sell(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => sellGoods(tx, body))
  }
  @Post('bills/:id/hand-over') handOver(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => handOver(tx, id, body))
  }
  @Post('bills/:id/take-back') takeBack(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => takeBack(tx, id, body))
  }
}
