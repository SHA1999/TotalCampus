import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common'
import {
  addSection,
  placeStudent,
  receipt,
  previewLesson,
  submitLesson,
  studentRecord,
  changeStudentRecord,
  progressStudent,
} from '@campus/domain'
import { run } from './session'

@Controller()
export class SchoolController {
  @Get('erp/students/:id') student(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => studentRecord(tx, id))
  }
  @Post('erp/students/:id') changeStudent(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => changeStudentRecord(tx, id, body))
  }
  @Post('erp/sections') section(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => addSection(tx, body))
  }
  @Post('students/:id/placement') placement(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => placeStudent(tx, id, body))
  }
  @Post('students/:id/progress') progress(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => progressStudent(tx, id, body))
  }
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
