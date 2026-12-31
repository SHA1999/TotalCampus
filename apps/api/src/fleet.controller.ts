import { Body, Controller, Get, Header, Headers, Param, Post, Req } from '@nestjs/common'
import {
  addRelease,
  agentAsks,
  agentTells,
  asAgent,
  changeBackups,
  changeRollout,
  continueSetup,
  firstAccountOf,
  fleet,
  identityMode,
  installer,
  joinFleet,
  newServerCode,
  recoveryFile,
  retireServer,
  rollBack,
  saveServer,
  setUpServer,
  type SetupWork,
  startRollout,
  withdrawRelease,
} from '@campus/domain'
import type { Tx } from '@campus/database'
import { provider } from './gate'
import { spend, type Visitor } from './limits'
import { db, failure, run } from './session'

// The address that a server calls. With Keycloak it is the configured one, whatever the request says.
type Asked = Visitor & { headers: Record<string, string | string[] | undefined> }
const portalOf = (req: Asked) =>
  identityMode() === 'keycloak'
    ? provider().settings.apps.web!.origin
    : 'http://' +
      String(req.headers['x-forwarded-host'] ?? req.headers.host).replace(/[^\w.:-]/g, '')
// The answer goes out first. The page then follows the steps.
const begin = async (work: Promise<SetupWork>, portal: string) => {
  const { started, install } = await work
  if (install) void install(db, portal)
  return started
}

// Which release each server runs and how the next one gets there. For the company's own team.
@Controller('platform/fleet')
export class DeploymentsController {
  @Get() fleet(@Headers('authorization') auth: string) {
    return run(auth, fleet)
  }
  @Post('servers') server(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveServer(tx, body))
  }
  @Post('setups') setup(
    @Headers('authorization') auth: string,
    @Req() req: Asked,
    @Body() body: unknown,
  ) {
    return begin(
      run(auth, (tx) => setUpServer(tx, body, portalOf(req))),
      portalOf(req),
    )
  }
  @Post('setups/:id') again(
    @Headers('authorization') auth: string,
    @Req() req: Asked,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return begin(
      run(auth, (tx) => continueSetup(tx, id, body, portalOf(req))),
      portalOf(req),
    )
  }
  @Post('setups/:id/account') account(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => firstAccountOf(tx, id))
  }
  @Post('servers/:id/code') code(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => newServerCode(tx, id))
  }
  @Post('servers/:id/backups') backups(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => changeBackups(tx, id, body))
  }
  @Post('servers/:id/recovery') recovery(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => recoveryFile(tx, id))
  }
  @Post('servers/:id/remove') remove(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => retireServer(tx, id))
  }
  @Post('releases') release(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => addRelease(tx, body))
  }
  @Post('releases/:version/withdraw') withdraw(
    @Headers('authorization') auth: string,
    @Param('version') version: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => withdrawRelease(tx, version, body))
  }
  @Post('updates') update(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => startRollout(tx, body))
  }
  @Post('rollbacks') rollback(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => rollBack(tx, body))
  }
  @Post('updates/:id') change(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => changeRollout(tx, id, body))
  }
}

// The agents on the servers. They sign in with a key and not with an account, so no session is involved.
const header = 'x-campus-agent'
type Signed = { rawBody?: Buffer }
const agent = <T>(path: string, signature: string, req: Signed, work: (tx: Tx) => Promise<T>) =>
  asAgent(db, { path, header: signature, body: req.rawBody }, work).catch(failure)
@Controller('fleet')
export class AgentsController {
  // The same for everyone, and nothing in it is secret. The code that lets a server join is not in it.
  @Get('install.sh') @Header('Content-Type', 'text/x-shellscript; charset=utf-8') script(
    @Req() req: Asked,
  ) {
    spend(req, 'fleet-install', 60)
    try {
      return installer(portalOf(req))
    } catch (err) {
      return failure(err)
    }
  }
  @Post('join') join(@Req() req: Visitor, @Body() body: unknown) {
    spend(req, 'fleet-join', 10)
    return joinFleet(db, body).catch(failure)
  }
  @Post('poll') poll(
    @Headers(header) signature: string,
    @Req() req: Signed,
    @Body() body: unknown,
  ) {
    return agent('/fleet/poll', signature, req, (tx) => agentAsks(tx, body))
  }
  @Post('jobs/:id') job(
    @Headers(header) signature: string,
    @Param('id') id: string,
    @Req() req: Signed,
    @Body() body: unknown,
  ) {
    return agent('/fleet/jobs/' + id, signature, req, (tx) => agentTells(tx, id, body))
  }
}
