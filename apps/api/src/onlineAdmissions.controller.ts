import { Body, Controller, Get, Headers, Param, Post, Query, Req } from '@nestjs/common'
import {
  admissionForm,
  answerApplication,
  applicationDesk,
  applicationDetail,
  applicationProgress,
  certificateDesk,
  changeApplication,
  importRecords,
  issueCertificate,
  saveAdmissionSettings,
  saveSlot,
  submitApplication,
  voidCertificate,
  withdrawStudent,
} from '@campus/domain'
import { spend, type Visitor } from './limits'
import { run, runPublic } from './session'

@Controller()
export class OnlineAdmissionsController {
  @Get('public/admissions/:school') form(@Param('school') school: string) {
    return runPublic(school, admissionForm)
  }
  @Post('public/admissions/:school') submit(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'apply', 25)
    return runPublic(school, (tx) => submitApplication(tx, school, body))
  }
  @Post('public/admissions/:school/status') status(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'status', 60)
    return runPublic(school, (tx) => applicationProgress(tx, school, body))
  }
  @Post('public/admissions/:school/answer') answer(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'status', 60)
    return runPublic(school, (tx) => answerApplication(tx, school, body))
  }

  @Get('applications') desk(@Headers('authorization') auth: string) {
    return run(auth, applicationDesk)
  }
  @Get('applications/:id') detail(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => applicationDetail(tx, id))
  }
  @Post('applications/:id') change(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => changeApplication(tx, id, body))
  }
  @Post('admission-settings') settings(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveAdmissionSettings(tx, body))
  }
  @Post('admission-slots') slot(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveSlot(tx, body))
  }
  @Post('imports') import(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => importRecords(tx, body))
  }

  @Get('erp/certificates') certificates(
    @Headers('authorization') auth: string,
    @Query() query: unknown,
  ) {
    return run(auth, (tx) => certificateDesk(tx, query))
  }
  @Post('erp/certificates') issue(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => issueCertificate(tx, body))
  }
  @Post('erp/certificates/:id/cancel') cancel(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => voidCertificate(tx, id, body))
  }
  @Post('erp/withdrawals') withdraw(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => withdrawStudent(tx, body))
  }
}
