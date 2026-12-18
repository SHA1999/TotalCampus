import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common'
import { receipt, previewLesson, submitLesson } from '@campus/domain'
import { run } from './session'

@Controller()
export class SchoolController {
  @Get('students/:id/lesson') preview(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => previewLesson(tx, id))
  }
  @Post('students/:id/lesson') answer(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => submitLesson(tx, id, body))
  }
  @Post('students/:id/demo-receipt') paid(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => receipt(tx, id))
  }
}
