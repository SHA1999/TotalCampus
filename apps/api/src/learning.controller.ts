import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common'
import {
  classDetail,
  finishLesson,
  learnerCourse,
  learners,
  learnerWork,
  learning,
  markWork,
  tickWork,
  moveContent,
  removeContent,
  saveCourseLesson,
  saveLecture,
  saveUnit,
  saveWork,
  submitWork,
  teaching,
  workDetail,
} from '@campus/domain'
import { run } from './session'

@Controller('learning')
export class LearningController {
  @Get('teaching') home(@Headers('authorization') auth: string) {
    return run(auth, teaching)
  }
  @Get('classes/:section/:subject') detail(
    @Headers('authorization') auth: string,
    @Param('section') section: string,
    @Param('subject') subject: string,
    @Query() query: unknown,
  ) {
    return run(auth, (tx) => classDetail(tx, section, subject, query))
  }
  @Post('units') unit(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveUnit(tx, body))
  }
  @Post('lessons') lesson(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveCourseLesson(tx, body))
  }
  @Post('move') move(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => moveContent(tx, body))
  }
  @Post('remove') remove(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => removeContent(tx, body))
  }
  @Post('lectures') lecture(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveLecture(tx, body))
  }
  @Post('work') work(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveWork(tx, body))
  }
  @Get('work/:id') answers(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => workDetail(tx, id))
  }
  @Post('work/:id/marks') mark(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => markWork(tx, id, body))
  }
  @Post('work/:id/brought') brought(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => tickWork(tx, id, body))
  }
  @Get('students') mine(@Headers('authorization') auth: string) {
    return run(auth, learners)
  }
  @Get('students/:id') learner(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Query() query: unknown,
  ) {
    return run(auth, (tx) => learning(tx, id, query))
  }
  @Get('students/:id/subjects/:subject') course(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('subject') subject: string,
  ) {
    return run(auth, (tx) => learnerCourse(tx, id, subject))
  }
  @Post('students/:id/lessons/:lesson') finish(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('lesson') lesson: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => finishLesson(tx, id, lesson, body))
  }
  @Get('students/:id/work/:work') task(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('work') work: string,
  ) {
    return run(auth, (tx) => learnerWork(tx, id, work))
  }
  @Post('students/:id/work/:work') submit(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Param('work') work: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => submitWork(tx, id, work, body))
  }
}
