import {
  Body,
  Controller,
  Get,
  Headers,
  Header,
  HttpCode,
  Query,
  Req,
  Param,
  Post,
  HttpException,
} from '@nestjs/common'
import { sessionChoice } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import {
  member,
  account,
  askProvider,
  verifyMeta,
  verifyCall,
  equal,
  handleCall,
  incomingVoice,
  handleMeta,
  readMsg91,
  reportDelivery,
  pullGmail,
  pullOutlook,
  receive,
  type Account,
  asStaff,
  facebookLeads,
} from '@campus/domain'
import { db, actor, run } from './session'

function config(
  school: string,
  provider: 'Gmail' | 'Outlook' | 'WhatsApp' | 'Exotel' | 'Twilio' | 'MSG91',
) {
  if (!sessionChoice.safeParse({ school }).success) throw new HttpException('Unknown school', 404)
  const c = account(school, provider)
  if (!c) throw new HttpException('No live connector configured', 404)
  return c
}
async function hook<T>(school: string, provider: string, fn: (tx: Tx) => Promise<T>) {
  return asStaff(db, { school, user: 'staff-' + school }, async (tx) => {
    if (
      (
        await tx.execute(
          sql`SELECT FROM campus.preferences WHERE provider=${provider} AND NOT enabled`,
        )
      ).rowCount
    )
      throw new HttpException('Disabled', 403)
    return fn(tx)
  })
}

@Controller()
export class IntegrationsController {
  @Post('gmail/sync') sync(@Headers('authorization') auth: string) {
    return this.pull(auth, 'Gmail')
  }
  @Post('outlook/sync') syncOutlook(@Headers('authorization') auth: string) {
    return this.pull(auth, 'Outlook')
  }
  private pull(auth: string, provider: 'Gmail' | 'Outlook') {
    return run(auth, async (tx) => {
      const { school } = actor(auth)
      if (
        !(await member(tx)).permissions.crmAdmin ||
        (
          await tx.execute(
            sql`SELECT FROM campus.preferences WHERE provider=${provider} AND NOT enabled`,
          )
        ).rowCount
      )
        throw new HttpException('Access denied', 403)
      const c = config(school, provider)
      const mail = await askProvider(
        provider,
        () => (provider === 'Gmail' ? pullGmail(c) : pullOutlook(c)),
        'A school administrator can replace it in CRM settings, under Connectors.',
      )
      let imported = 0
      for (const message of mail) if (await receive(tx, provider, message)) imported++
      return { imported, checked: mail.length }
    })
  }
  @Get('hooks/:school/WhatsApp') challenge(@Param('school') school: string, @Query() q: Account) {
    const c = config(school, 'WhatsApp')
    if (q['hub.mode'] !== 'subscribe' || !equal(q['hub.verify_token'] || '', c.verifyToken))
      throw new HttpException('Invalid token', 403)
    return q['hub.challenge']
  }
  @HttpCode(200) @Post('hooks/:school/WhatsApp') whatsApp(
    @Param('school') school: string,
    @Headers('x-hub-signature-256') signature: string,
    @Req() req: { rawBody: Buffer },
    @Body() body: unknown,
  ) {
    const c = config(school, 'WhatsApp')
    if (!req.rawBody || !verifyMeta(c, req.rawBody, signature || ''))
      throw new HttpException('Invalid signature', 403)
    return hook(school, 'WhatsApp', (tx) => handleMeta(tx, c, body))
  }
  // MSG91 does not sign its reports, so the school gives it a secret to send as a header.
  @HttpCode(200) @Post('hooks/:school/MSG91') smsReports(
    @Param('school') school: string,
    @Headers('x-report-secret') secret: string,
    @Body() body: unknown,
  ) {
    const c = config(school, 'MSG91')
    if (!equal(secret || '', c.reportSecret)) throw new HttpException('Invalid secret', 403)
    return hook(school, 'MSG91', async (tx) => {
      for (const report of readMsg91(body)) await reportDelivery(tx, school, 'SMS', report)
      return { ok: true }
    })
  }
  // Facebook lead ads use the same Meta app as WhatsApp: its verify token, app secret and token.
  @Get('hooks/:school/Facebook') facebookChallenge(
    @Param('school') school: string,
    @Query() q: Account,
  ) {
    return this.challenge(school, q)
  }
  @HttpCode(200) @Post('hooks/:school/Facebook') facebook(
    @Param('school') school: string,
    @Headers('x-hub-signature-256') signature: string,
    @Req() req: { rawBody: Buffer },
    @Body() body: unknown,
  ) {
    const c = config(school, 'WhatsApp')
    if (!req.rawBody || !verifyMeta(c, req.rawBody, signature || ''))
      throw new HttpException('Invalid signature', 403)
    return hook(school, 'WhatsApp', (tx) => facebookLeads(tx, school, c, body))
  }
  @Post('hooks/:school/Twilio/incoming')
  @HttpCode(200)
  @Header('Content-Type', 'text/xml')
  incoming(
    @Param('school') school: string,
    @Headers('x-twilio-signature') signature: string,
    @Body() body: Account,
  ) {
    const c = config(school, 'Twilio')
    if (!verifyCall(c, 'Twilio', 'incoming', body, signature || ''))
      throw new HttpException('Invalid signature', 403)
    return hook(school, 'Twilio', (tx) => incomingVoice(tx, c, body))
  }
  @Post('hooks/:school/:provider/:id') @HttpCode(200) @Header('Content-Type', 'text/xml') call(
    @Param('school') school: string,
    @Param('provider') provider: string,
    @Param('id') id: string,
    @Headers('x-twilio-signature') sig: string,
    @Query('proof') proof: string,
    @Body() body: Account,
  ) {
    if (provider !== 'Twilio' && provider !== 'Exotel')
      throw new HttpException('Invalid provider', 404)
    const c = config(school, provider)
    if (!verifyCall(c, provider, id, body, (provider === 'Twilio' ? sig : proof) || ''))
      throw new HttpException('Invalid signature', 403)
    return hook(school, provider, (tx) => handleCall(tx, provider, c, id, body)).then(
      () => '<Response/>',
    )
  }
}
