import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Param,
  Post,
  Req,
} from '@nestjs/common'
import {
  captureForm,
  captureLead,
  checkCaptureKey,
  googleLead,
  submitEnquiry,
  webhookLead,
} from '@campus/domain'
import { spend, type Visitor } from './limits'
import { runPublic } from './session'

// Leads that arrive without a staff sign-in: the public enquiry form and ad lead webhooks.
@Controller()
export class CaptureController {
  @Get('public/enquiries/:school') form(@Param('school') school: string) {
    return runPublic(school, captureForm)
  }
  @Post('public/enquiries/:school') submit(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: unknown,
  ) {
    // Families at an open day share the school's Wi-Fi, and mobile networks put many behind one address.
    spend(req, 'enquire', 60)
    return runPublic(school, (tx) => submitEnquiry(tx, school, body))
  }
  // For websites, landing pages and tools such as Zapier or Make. The key goes in a header.
  @Post('hooks/:school/leads') @HttpCode(200) lead(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Headers('x-lead-key') key: string,
    @Body() body: unknown,
  ) {
    spend(req, 'lead-hook', 300)
    if (!key) throw new HttpException('Invalid key', 403)
    return runPublic(
      school,
      (tx) => captureLead(tx, school, webhookLead(body), 'Webhook', key),
      true,
    )
  }
  // Google Ads lead form extensions send the key inside the body.
  @Post('hooks/:school/google-ads') @HttpCode(200) google(
    @Req() req: Visitor,
    @Param('school') school: string,
    @Body() body: Record<string, unknown>,
  ) {
    spend(req, 'lead-hook', 300)
    const { key, test, lead } = googleLead(body ?? {})
    if (!key) throw new HttpException('Invalid key', 403)
    // Google's "Send test data" button only checks the key.
    if (test) return runPublic(school, (tx) => checkCaptureKey(tx, school, key))
    return runPublic(school, (tx) => captureLead(tx, school, lead, 'Webhook', key), true)
  }
}
