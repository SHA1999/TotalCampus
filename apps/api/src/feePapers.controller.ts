import { Controller, Get, Headers, Param, Res } from '@nestjs/common'
import { drawFeePaper, feePaper, feePaperName } from '@campus/domain'
import { actor, attempt, failure, fileTicket, openTicket, run } from './session'

type Reply = {
  headers: (values: Record<string, string | number>) => Reply
  send: (body: Buffer) => void
}

// Bills and receipts as PDF files, for the accounts office and for families.
@Controller()
export class FeePapersController {
  // A phone or a new browser tab cannot send the session, so it gets an address for this one file.
  @Get('fee-papers/:kind/:id') async open(
    @Headers('authorization') auth: string,
    @Param('kind') kind: string,
    @Param('id') id: string,
  ) {
    await run(auth, (tx) => feePaper(tx, kind, id))
    return { path: 'fee-files/' + fileTicket(actor(auth), kind + ':' + id.toLowerCase()) }
  }
  @Get('fee-files/:ticket') async file(@Param('ticket') ticket: string, @Res() reply: Reply) {
    const { session, file } = openTicket(ticket)
    const [kind, id = ''] = file.split(':')
    const found = await attempt(
      () => session,
      (tx) => feePaper(tx, kind, id),
    )
    const bytes = await drawFeePaper(found).catch(failure)
    const name = encodeURIComponent(feePaperName(found.paper.kind, found.paper.about.voucher))
    reply
      .headers({
        'Content-Type': 'application/pdf',
        'Content-Length': bytes.length,
        'Content-Disposition': "attachment; filename*=UTF-8''" + name,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      })
      .send(bytes)
  }
}
