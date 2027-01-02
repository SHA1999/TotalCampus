import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common'
import type { FastifyReply } from 'fastify'
import { schoolId } from '@campus/contracts'
import {
  addSection,
  changeSection,
  deleteSection,
  changeStudentsInSection,
  listStudents,
  studentSummary,
  sectionRolls,
  placeStudent,
  receipt,
  studentRecord,
  changeStudentRecord,
  progressStudent,
  promoteStudents,
  findGuardians,
  repeatedGuardians,
  joinRepeated,
  erpToday,
  readLogo,
  saveLogo,
  removeLogo,
  signInLogo,
  schoolProfile,
  saveSchoolProfile,
  listBranches,
  saveBranch,
} from '@campus/domain'
import { db, run } from './session'

@Controller()
export class SchoolController {
  @Get('students') students(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => listStudents(tx, query))
  }
  @Get('students/summary') summary(@Headers('authorization') auth: string) {
    return run(auth, studentSummary)
  }
  @Get('erp/today') today(@Headers('authorization') auth: string) {
    return run(auth, erpToday)
  }
  @Get('erp/guardians') guardians(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => findGuardians(tx, query))
  }
  @Get('erp/guardians/repeated') repeated(@Headers('authorization') auth: string) {
    return run(auth, repeatedGuardians)
  }
  @Post('erp/guardians/join') join(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => joinRepeated(tx, body))
  }
  @Get('school/profile') profile(@Headers('authorization') auth: string) {
    return run(auth, schoolProfile)
  }
  @Get('school/logo/:id')
  @Header('X-Content-Type-Options', 'nosniff')
  async logo(@Headers('authorization') auth: string, @Param('id') id: string) {
    return new StreamableFile(await run(auth, (tx) => readLogo(tx, id)), { type: 'image/png' })
  }
  // Open to everyone: the sign-in pages show it. Without a logo they keep the CampusWeave one.
  @Get('public/logo') async publicLogo(
    @Res({ passthrough: true }) reply: FastifyReply,
    @Query('school') school?: string,
  ) {
    const named = schoolId.safeParse(school)
    const logo = await signInLogo(db, named.success ? named.data : undefined)
    if (logo) return new StreamableFile(logo, { type: 'image/png' })
    reply.code(204)
  }
  // The body is the logo itself, already made smaller by the browser.
  @Post('school/logo') changeLogo(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveLogo(tx, body))
  }
  @Post('school/logo/remove') dropLogo(@Headers('authorization') auth: string) {
    return run(auth, removeLogo)
  }
  @Post('school/profile') saveProfile(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveSchoolProfile(tx, body))
  }
  @Get('school/branches') branches(@Headers('authorization') auth: string) {
    return run(auth, listBranches)
  }
  @Post('school/branches') changeBranch(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveBranch(tx, body))
  }
  @Get('erp/sections/:id/rolls') rolls(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => sectionRolls(tx, id))
  }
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
  @Post('erp/sections/:id') editSection(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => changeSection(tx, id, body))
  }
  @Post('erp/sections/:id/delete') removeSection(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => deleteSection(tx, id, body))
  }
  @Post('erp/sections/:id/students') sectionStudents(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => changeStudentsInSection(tx, id, body))
  }
  @Post('erp/sections/:id/promote') promote(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => promoteStudents(tx, id, body))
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
  @Post('students/:id/demo-receipt') paid(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => receipt(tx, id))
  }
}
