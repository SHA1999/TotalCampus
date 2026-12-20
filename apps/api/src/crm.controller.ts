import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common'
import { crmCommand } from '@campus/contracts'
import { readFile, command, identityMode } from '@campus/domain'
import { run } from './session'
import { saveMember } from './accounts'

@Controller()
export class CRMController {
  @Post('crm') async mutate(@Headers('authorization') auth: string, @Body() body: unknown) {
    const result = await run(auth, (tx) => command(tx, body))
    const saved = crmCommand.safeParse(body)
    if (saved.data?.action === 'staff' && identityMode() === 'keycloak')
      await saveMember(auth, saved.data.login, saved.data.password)
    return result
  }
  @Get('media/:id') media(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => readFile(tx, id))
  }
}
