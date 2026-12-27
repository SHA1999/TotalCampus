import { sql, type DB, type Tx } from '@campus/database'
import type { MailPage } from '@campus/integrations'
import { log } from '@campus/monitoring'
import { asStaff } from '../access'
import { logoId, readLogo, schoolProfile } from '../schoolProfile'
import { automation } from '../workflow'
import { codeEmail, type EmailBrand } from './render'

export { alertLooks, messageLooks } from './looks'
export { replyEmail, type ReplyPage } from './reply'
export { codeEmail, designedEmail, letterEmail, type EmailBrand } from './render'

// The school's name, contacts and logo, from its school profile.
export async function emailBrand(tx: Tx): Promise<EmailBrand> {
  const [s] = (await tx.execute(sql`SELECT name FROM campus.schools`)).rows
  const { address, phone, email, website } = await schoolProfile(tx)
  const id = await logoId(tx)
  const site = process.env.TC_PUBLIC_URL?.replace(/\/$/, '')
  return {
    school: String(s?.name ?? 'School'),
    address,
    phone,
    email,
    website,
    // An email without its logo is better than no email.
    logo: id ? await readLogo(tx, id).catch(() => undefined) : undefined,
    portal: site && site + '/portal',
  }
}

// Designs an email just before it is sent. A fault here never holds the message back: it goes as plain text.
export async function design(draw: () => Promise<MailPage>): Promise<MailPage | undefined> {
  try {
    return await draw()
  } catch (e) {
    log.error('Email design failed. Sending plain text.', { err: e })
    return undefined
  }
}
// The worker cannot read the school profile itself, so it asks as the school's automation member.
export const designAs = (
  api: DB | undefined,
  school: string,
  draw: (brand: EmailBrand, tx: Tx) => MailPage | Promise<MailPage>,
) =>
  api &&
  design(() => asStaff(api, automation(school), async (tx) => draw(await emailBrand(tx), tx)))
// A code email, designed in the caller's own transaction. Everyone in a school may read its profile.
export const designCode = (tx: Tx, subject: string, body: string, code: string) =>
  design(async () => codeEmail(await emailBrand(tx), { subject, body }, code))
