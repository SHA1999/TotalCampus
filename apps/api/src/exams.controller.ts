import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common'
import {
  createExam,
  examList,
  examResults,
  markSheet,
  publishExam,
  removeExam,
  removePaper,
  saveGradeScale,
  saveMarkSheet,
  savePaper,
  withdrawExam,
} from '@campus/domain'
import { run } from './session'

@Controller('erp')
export class ExamsController {
  @Get('exams') list(@Headers('authorization') auth: string) {
    return run(auth, (tx) => examList(tx))
  }
  @Post('exams') create(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => createExam(tx, body))
  }
  @Post('grades') grades(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveGradeScale(tx, body))
  }
  @Post('exams/:id/remove') remove(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => removeExam(tx, id, body))
  }
  @Post('exams/:id/papers') paper(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => savePaper(tx, id, body))
  }
  @Post('papers/:id/remove') dropPaper(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => removePaper(tx, id, body))
  }
  @Get('papers/:id/marks/:section') sheet(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('section') section: string,
  ) {
    return run(auth, (tx) => markSheet(tx, id, section))
  }
  @Post('papers/:id/marks/:section') marks(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('section') section: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveMarkSheet(tx, id, section, body))
  }
  @Get('exams/:id/results') results(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => examResults(tx, id))
  }
  @Post('exams/:id/publish') publish(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => publishExam(tx, id, body))
  }
  @Post('exams/:id/withdraw') withdraw(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => withdrawExam(tx, id, body))
  }
}
