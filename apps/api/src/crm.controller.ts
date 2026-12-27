import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req } from '@nestjs/common'
import { crmCommand } from '@campus/contracts'
import {
  readFile,
  command,
  crmRecords,
  identityMode,
  crmReport,
  downloadReport,
  unknownMail,
  unknownMailCount,
  waitingWork,
  crmToday,
  supportRequests,
  waitingMessages,
  writable,
  previewMessage,
  previewReply,
  replyDraft,
  replyLink,
  tryAccount,
} from '@campus/domain'
import { failure, run } from './session'
import { saveMember } from './accounts'
import { senderOf, type Visitor } from './limits'

@Controller()
export class CRMController {
  @Post('crm') async mutate(@Headers('authorization') auth: string, @Body() body: unknown) {
    await tryAccount((step) => run(auth, step), body).catch(failure)
    const result = await run(auth, (tx) => command(tx, body))
    const saved = crmCommand.safeParse(body)
    if (saved.data?.action === 'staff' && identityMode() === 'keycloak')
      await saveMember(auth, saved.data.login, saved.data.password)
    return result
  }
  @Get('crm/records') records(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => crmRecords(tx, query))
  }
  @Get('crm/reports') report(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => crmReport(tx, query))
  }
  @Post('crm/reports/download') download(
    @Req() req: Visitor,
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => downloadReport(tx, body, senderOf(req)))
  }
  @Get('crm/messages') messages(@Headers('authorization') auth: string) {
    return run(auth, (tx) => waitingMessages(tx))
  }
  @Get('crm/mail') mail(@Headers('authorization') auth: string) {
    return run(auth, async (tx) => {
      await writable(tx)
      return unknownMail(tx)
    })
  }
  // Small enough to ask for every minute while the CRM is open.
  @Get('crm/unread') unread(@Headers('authorization') auth: string) {
    return run(auth, async (tx) => {
      const { emails, support, supportLate } = await waitingWork(tx)
      return { emails, support, supportLate, newSenders: await unknownMailCount(tx) }
    })
  }
  // The home page of the CRM in one call.
  @Get('crm/today') today(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => crmToday(tx, query))
  }
  @Get('crm/support') support(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => supportRequests(tx, query))
  }
  @Post('crm/messages/preview') preview(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => previewMessage(tx, body))
  }
  // What a reply to an enquiry can say about a class and year.
  @Get('crm/replies/draft') draft(@Headers('authorization') auth: string, @Query() query: unknown) {
    return run(auth, (tx) => replyDraft(tx, query))
  }
  @Post('crm/replies/preview') @HttpCode(200) reply(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => previewReply(tx, body))
  }
  @Get('crm/replies/:id/link') link(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => replyLink(tx, id))
  }
  @Get('media/:id') media(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => readFile(tx, id))
  }
}
