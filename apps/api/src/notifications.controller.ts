import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common'
import {
  changeRequest,
  familyContacts,
  familyInbox,
  messageGuardians,
  messageStudents,
  messageThreads,
  notificationCentre,
  postMessage,
  readNotifications,
  savePhone,
  saveTemplate,
  setPreference,
  startThread,
  threadMessages,
} from '@campus/domain'
import { actor, run } from './session'

@Controller()
export class NotificationsController {
  @Get('erp/notifications') centre(@Headers('authorization') auth: string) {
    return run(auth, notificationCentre)
  }
  @Post('erp/notifications/templates') template(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => saveTemplate(tx, body))
  }
  @Get('portal/notifications') inbox(@Headers('authorization') auth: string) {
    return run(auth, familyInbox)
  }
  @Post('portal/notifications/read') read(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => readNotifications(tx, body))
  }
  @Post('portal/notifications/preferences') preference(
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => setPreference(tx, body))
  }
  @Post('portal/phone') phone(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => savePhone(tx, actor(auth).session, body))
  }
  @Get('portal/students/:id/contacts') contacts(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => familyContacts(tx, id))
  }
  @Get('erp/messages/students') students(
    @Headers('authorization') auth: string,
    @Query() query: unknown,
  ) {
    return run(auth, (tx) => messageStudents(tx, query))
  }
  @Get('erp/messages/students/:id/guardians') guardians(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => messageGuardians(tx, id))
  }
  // Staff and families share these. The database decides which side of a thread the caller is on.
  @Get('messages') threads(@Headers('authorization') auth: string) {
    return run(auth, messageThreads)
  }
  @Post('messages') start(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => startThread(tx, body))
  }
  @Get('messages/:id') messages(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => threadMessages(tx, id))
  }
  @Post('messages/:id') post(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => postMessage(tx, id, body))
  }
  // Staff hand over, resolve or reopen what a family asked, or leave a note for colleagues.
  @Post('messages/:id/request') request(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => changeRequest(tx, id, body))
  }
}
