export type Mail = {
  id: string
  from: string
  name: string
  subject: string
  body: string
  received: string
  // A newsletter, a receipt or another message that no person wrote to the school.
  automatic: boolean
  // The provider's ID of the first email in the conversation.
  thread?: string
  // Set when this is the notice that an email of ours came back.
  returned?: Returned
  // The school's own mail, or mail from a system that says it wants no answer.
  unanswerable?: true
}
export type Returned = { to: string[]; subject: string; reason: string }
// Given message IDs, answers with the ones the school has not stored yet, in the same order.
export type Fresh = (ids: string[]) => Promise<string[]>

export const automatic = (from: string, header: (name: string) => string) =>
  !!header('list-unsubscribe') ||
  !!header('list-id') ||
  /^(bulk|list|junk)$/i.test(header('precedence').trim()) ||
  /^auto-/i.test(header('auto-submitted').trim()) ||
  /^([^@]*[-_.+])?(no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer-daemon|postmaster|newsletter|notifications?)\b/i.test(
    from,
  )

export const wantsNoAnswer = (header: (name: string) => string) =>
  /auto|bulk/i.test(header('precedence')) ||
  ['x-autoreply', 'x-autorespond', 'x-auto-response-suppress'].some((name) => header(name))

const addresses = (text: string) => [
  ...new Set((text.match(/[\w.+'-]+@[\w-]+(\.[\w-]+)+/g) ?? []).map((a) => a.toLowerCase())),
]
// Status codes from RFC 3463. The first digit is 5 when the mail service has given up.
const reasonFor = (text: string) => {
  const code = text.match(/\b5\.\d{1,3}\.\d{1,3}\b/)?.[0] ?? ''
  if (/^5\.1\.(1|2|3|10)$/.test(code)) return 'This email address does not exist.'
  if (code === '5.2.2') return 'The family’s mailbox is full.'
  if (code === '5.2.1') return 'The family’s mailbox is turned off.'
  if (/^5\.7\./.test(code)) return 'The family’s mail service refused the email.'
  return 'The email came back.'
}
// Reads a "could not be delivered" notice. A notice about a delay is not one: the mail may still arrive.
export function returnedMail(
  from: string,
  subject: string,
  failed: string,
  text: string,
): Returned | undefined {
  if (!/^(mailer-daemon|postmaster|microsoftexchange[0-9a-f]+)@/i.test(from)) return undefined
  const outlook = subject.match(/^\s*undeliverable:\s*(.*)$/i)
  if (!outlook && !/^action:\s*failed\b/im.test(text)) return undefined
  return {
    to: addresses(failed || text),
    subject: outlook?.[1].trim() ?? '',
    reason: reasonFor(text),
  }
}
