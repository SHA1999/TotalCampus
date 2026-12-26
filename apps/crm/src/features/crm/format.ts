import type { CRM, Contact, Enquiry, Interaction, Workspace } from '@campus/contracts'
import type { CRMData } from './records'

export function stamp(d: string) {
  return new Date(d).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  })
}
export const leadName = (data: CRMData, id: string) =>
  data.enquiries.find((e) => e.id === id)?.student || 'Unknown'
export const isNewEmail = (i: Interaction) =>
  i.channel === 'Email' && i.direction === 'Inbound' && i.seen === false
export const operator = (data: Pick<Workspace, 'crm'>, login: string) =>
  data.crm.team.find((t) => t.login === login)?.name || login
type Reply = Pick<Contact, 'deadline' | 'responded'>
// The deadline for the school's first reply to a new family. It is not the follow-up date staff set.
export function firstReply(c: Reply, stage?: Enquiry['stage']) {
  if (!c.deadline) return ''
  if (c.responded)
    return Date.parse(c.responded) <= Date.parse(c.deadline)
      ? 'First reply sent on time'
      : 'First reply sent late'
  // Admitted and lost families no longer wait for a reply.
  if (stage === 'Admitted' || stage === 'Lost') return ''
  return (replyLate(c) ? 'First reply overdue since ' : 'First reply due by ') + stamp(c.deadline)
}
export const replyLate = (c: Reply, stage?: Enquiry['stage']) =>
  !!c.deadline &&
  !c.responded &&
  stage !== 'Admitted' &&
  stage !== 'Lost' &&
  Date.parse(c.deadline) < Date.now()
export const price = (amount: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount / 100)

// Email goes through Outlook only when it is live and Gmail is not.
export function mailProvider(crm: CRM): 'Gmail' | 'Outlook' {
  const live = (p: string) => crm.connections.some((c) => c.provider === p && c.live && c.enabled)
  return live('Outlook') && !live('Gmail') ? 'Outlook' : 'Gmail'
}
export const contains = (s: string, q: string) => s.toLowerCase().includes(q.trim().toLowerCase())

// Demo mode simulates every connector. A staff server needs a live account for each one it uses.
const usable = (crm: CRM, provider: string) =>
  crm.connections.some((c) => c.provider === provider && c.enabled && (c.live || !crm.staffOnly))
export const callProviders = (crm: CRM) =>
  (['Exotel', 'Twilio'] as const).filter((p) => usable(crm, p))
// The channels staff can use now. Those that are not set up stay out of sight.
export function openChannels(crm: CRM): Interaction['channel'][] {
  return [
    ...(usable(crm, mailProvider(crm)) ? (['Email'] as const) : []),
    ...(usable(crm, 'WhatsApp') ? (['WhatsApp'] as const) : []),
    ...(callProviders(crm).length ? (['Call'] as const) : []),
    'Note',
  ]
}
