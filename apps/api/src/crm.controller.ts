import { Body, Controller, Get, Headers, Param, Post, Query, Req } from '@nestjs/common'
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
  waitingMessages,
  writable,
  previewMessage,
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
    return run(auth, async (tx) => ({
      emails: (await waitingWork(tx)).emails,
      newSenders: await unknownMailCount(tx),
    }))
  }
  @Post('crm/messages/preview') preview(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => previewMessage(tx, body))
  }
  @Get('media/:id') media(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => readFile(tx, id))
  }
}
