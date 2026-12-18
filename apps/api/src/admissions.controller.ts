import { Body, Controller, Get, Headers, Param, Patch, Post } from '@nestjs/common'
import { create, edit, workspace, timeline } from '@campus/domain'
import { run } from './session'

@Controller()
export class AdmissionsController {
  @Get('workspace') get(@Headers('authorization') auth: string) {
    return run(auth, workspace)
  }
  @Post('enquiries') create(
    @Headers('authorization') auth: string,
    @Body() body: Parameters<typeof create>[1],
  ) {
    return run(auth, (tx) => create(tx, body))
  }
  @Patch('enquiries/:id') update(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: Parameters<typeof edit>[2],
  ) {
    return run(auth, (tx) => edit(tx, id, body))
  }
  @Get('enquiries/:id/activity') activity(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => timeline(tx, id))
  }
}
