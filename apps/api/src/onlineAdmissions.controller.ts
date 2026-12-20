import { Body, Controller, Get, Headers, HttpException, Param, Post, Req } from '@nestjs/common'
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
import { run, runPublic } from './session'

// Public pages have no sign-in, so each address gets a small budget of attempts.
const budgets = new Map<string, { count: number; until: number }>()
export function spend(
  req: { ip?: string; headers?: Record<string, unknown> },
  kind: string,
  limit: number,
) {
  const forwarded = String(req.headers?.['x-forwarded-for'] ?? '')
    .split(',')[0]
    .trim()
  const key = kind + ':' + (forwarded || req.ip || 'unknown')
  const now = Date.now()
  for (const [k, entry] of budgets) if (entry.until <= now) budgets.delete(k)
  const entry = budgets.get(key) ?? { count: 0, until: now + 600_000 }
  if (entry.count >= limit || budgets.size >= 5000)
    throw new HttpException('Too many attempts. Wait ten minutes and try again.', 429)
  entry.count++
  budgets.set(key, entry)
}
export type Request = { ip?: string; headers?: Record<string, unknown> }

@Controller()
export class OnlineAdmissionsController {
  @Get('public/admissions/:school') form(@Param('school') school: string) {
    return runPublic(school, admissionForm)
  }
  @Post('public/admissions/:school') submit(
    @Req() req: Request,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'apply', 25)
    return runPublic(school, (tx) => submitApplication(tx, school, body))
  }
  @Post('public/admissions/:school/status') status(
    @Req() req: Request,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    spend(req, 'status', 60)
    return runPublic(school, (tx) => applicationProgress(tx, school, body))
  }
  @Post('public/admissions/:school/answer') answer(
    @Req() req: Request,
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

  @Get('erp/certificates') certificates(@Headers('authorization') auth: string) {
    return run(auth, certificateDesk)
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
