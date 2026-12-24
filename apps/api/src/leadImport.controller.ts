import { Body, Controller, Get, Headers, Param, Post, Req } from '@nestjs/common'
import {
  checkLeadImport,
  downloadLeads,
  downloadRowsToFix,
  leadImports,
  saveLeadImport,
  undoLeadImport,
} from '@campus/domain'
import { senderOf, type Visitor } from './limits'
import { run } from './session'

// Lists of leads that staff upload, and lead downloads.
@Controller('leads')
export class LeadImportController {
  @Get('imports') list(@Headers('authorization') auth: string) {
    return run(auth, leadImports)
  }
  @Post('imports') save(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveLeadImport(tx, body))
  }
  @Post('imports/check') check(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => checkLeadImport(tx, body))
  }
  @Post('imports/:id/undo') undo(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => undoLeadImport(tx, id))
  }
  @Post('imports/fix/download') fix(
    @Req() req: Visitor,
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => downloadRowsToFix(tx, body, senderOf(req)))
  }
  @Post('download') download(
    @Req() req: Visitor,
    @Headers('authorization') auth: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => downloadLeads(tx, body, senderOf(req)))
  }
}
