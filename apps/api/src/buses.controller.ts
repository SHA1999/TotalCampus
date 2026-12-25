import { Body, Controller, Get, Headers, HttpCode, Param, Post } from '@nestjs/common'
import {
  buses,
  driverBuses,
  endTrip,
  familyBus,
  familyBuses,
  moveBus,
  passStops,
  placeSchool,
  startTrip,
  transportSetup,
} from '@campus/domain'
import { run } from './session'

@Controller()
export class BusesController {
  @Get('portal/students/:id/bus') family(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => familyBus(tx, id))
  }
  @Get('portal/buses') familyAll(@Headers('authorization') auth: string) {
    return run(auth, familyBuses)
  }
  @Get('transport/buses') all(@Headers('authorization') auth: string) {
    return run(auth, buses)
  }
  @Get('driver/buses') mine(@Headers('authorization') auth: string) {
    return run(auth, driverBuses)
  }
  @Post('driver/trips') start(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => startTrip(tx, body))
  }
  @Post('driver/trips/:id/position') @HttpCode(200) move(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => moveBus(tx, id, body))
  }
  @Post('driver/trips/:id/stops') @HttpCode(200) pass(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => passStops(tx, id, body))
  }
  @Post('driver/trips/:id/end') @HttpCode(200) end(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => endTrip(tx, id))
  }
  @Get('erp/transport') setup(@Headers('authorization') auth: string) {
    return run(auth, transportSetup)
  }
  @Post('erp/transport/school') place(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => placeSchool(tx, body))
  }
}
