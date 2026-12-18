import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common'
import { readFile, command } from '@campus/domain'
import { run } from './session'

@Controller()
export class CRMController {
  @Post('crm') mutate(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => command(tx, body))
  }
  @Get('media/:id') media(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => readFile(tx, id))
  }
}
