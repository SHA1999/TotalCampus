import {
  autoTopics,
  automationLogin,
  mailWords,
  readEnquiry,
  type EnquiryAnswer,
} from '@campus/contracts'
import type { CRMData } from '../records'

// The last email from the family, and what it asks about.
export function askedIn(crm: CRMData['crm'], lead: string) {
  const log = crm.log.filter((i) => i.lead === lead)
  // Newest first.
  const at = log.findIndex((i) => i.channel === 'Email' && i.direction === 'Inbound')
  if (at < 0) return
  const mail = log[at]
  const read = readEnquiry(
    mail.subject,
    mailWords(mail.body, mail.subject),
    crm.answers as EnquiryAnswer[],
  )
  const answered = log.slice(0, at).some(
    (i) =>
      i.direction === 'Outbound' &&
      i.channel !== 'Note' &&
      i.status !== 'Failed' &&
      // A thank-you or reminder that went out by itself answers nothing.
      i.actor !== automationLogin,
  )
  return { ...read, subject: mail.subject, answered }
}
export type Asked = ReturnType<typeof askedIn>

const short: Record<string, string> = {
  'Admission process': 'Process',
  [autoTopics.fees]: 'Fees',
  'Visit to the school': 'Visit',
}
export const topicName = (topic: string) => short[topic] ?? topic
// "Ravi Nandan" is Ravi. "Mr. Nandan" and "Dr Rao" stay whole.
export const firstName = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/)
  return rest.length && first.length > 2 && !/^(mr|mrs|ms|miss|dr|prof|shri|smt)\.?$/i.test(first)
    ? first
    : name
}
