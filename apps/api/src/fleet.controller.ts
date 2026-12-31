import { Body, Controller, Get, Headers, Param, Post, Req } from '@nestjs/common'
import {
  addRelease,
  agentAsks,
  agentTells,
  asAgent,
  changeRollout,
  fleet,
  joinFleet,
  newServerCode,
  retireServer,
  rollBack,
  saveServer,
  startRollout,
  withdrawRelease,
} from '@campus/domain'
import type { Tx } from '@campus/database'
import { spend, type Visitor } from './limits'
import { db, failure, run } from './session'

// Which release each server runs and how the next one gets there. For the company's own team.
@Controller('platform/fleet')
export class DeploymentsController {
  @Get() fleet(@Headers('authorization') auth: string) {
    return run(auth, fleet)
  }
  @Post('servers') server(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveServer(tx, body))
  }
  @Post('servers/:id/code') code(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => newServerCode(tx, id))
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
