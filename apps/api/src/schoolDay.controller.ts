import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common'
import {
  attendanceDay,
  attendanceSummary,
  changeHoliday,
  changeLesson,
  decideLeave,
  leaveList,
  leavePupils,
  readRegister,
  requestLeave,
  saveRegister,
  saveRoom,
  saveSubject,
  saveWeek,
  schoolDay,
  setClassTeacher,
  timetable,
} from '@campus/domain'
import { run } from './session'

@Controller('erp')
export class SchoolDayController {
  @Get('school-day') setup(@Headers('authorization') auth: string) {
    return run(auth, (tx) => schoolDay(tx))
  }
  @Post('school-day') week(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveWeek(tx, body))
  }
  @Post('holidays') holiday(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => changeHoliday(tx, body))
  }
  @Post('subjects') subject(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveSubject(tx, body))
  }
  @Post('rooms') room(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveRoom(tx, body))
  }
  @Post('sections/:id/teacher') teacher(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => setClassTeacher(tx, id, body))
  }
  @Get('timetable') lessons(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => timetable(tx, query))
  }
  @Post('timetable/:section') lesson(
    @Headers('authorization') auth: string,
    @Param('section') section: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => changeLesson(tx, section, body))
  }
  @Get('attendance') day(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => attendanceDay(tx, query))
  }
  @Get('attendance/:section') register(
    @Headers('authorization') auth: string,
    @Param('section') section: string,
    @Query() query: unknown,
  ) {
    return run(auth, (tx) => readRegister(tx, section, query))
  }
  @Get('attendance/:section/summary') summary(
    @Headers('authorization') auth: string,
    @Param('section') section: string,
    @Query() query: unknown,
  ) {
    return run(auth, (tx) => attendanceSummary(tx, section, query))
  }
  @Post('attendance/:section/:day') mark(
    @Headers('authorization') auth: string,
    @Param('section') section: string,
    @Param('day') day: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveRegister(tx, section, day, body))
  }
  @Get('leave') leave(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => leaveList(tx, query))
  }
  @Get('leave/students') pupils(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => leavePupils(tx, query))
  }
  @Post('leave') ask(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => requestLeave(tx, body))
  }
  @Post('leave/:id') decide(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => decideLeave(tx, id, body))
  }
}
