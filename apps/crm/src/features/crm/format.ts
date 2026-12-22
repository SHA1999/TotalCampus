import { type Workspace, type Contact } from '@campus/contracts'

export function stamp(d: string) {
  return new Date(d).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  })
}
export const leadName = (data: Workspace, id: string) =>
  data.enquiries.find((e) => e.id === id)?.student || 'Unknown'
export const operator = (data: Workspace, login: string) =>
  data.crm.team.find((t) => t.login === login)?.name || login
export function deadline(c: Pick<Contact, 'deadline' | 'responded'>) {
  if (!c.deadline) return 'No deadline'
  if (c.responded) return c.responded <= c.deadline ? 'SLA met' : 'Late response'
  return (Date.parse(c.deadline) < Date.now() ? 'Overdue · ' : 'Due · ') + stamp(c.deadline)
}
export const price = (amount: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount / 100)
export const contains = (s: string, q: string) => s.toLowerCase().includes(q.trim().toLowerCase())

export function availableLeads(data: Workspace) {
  const converted = new Set(data.crm.deals.map((d) => d.lead))
  return data.enquiries.filter((e) => e.stage !== 'Admitted' && !converted.has(e.id))
}

// Email goes through Outlook only when it is live and Gmail is not.
export function mailProvider(crm: Workspace['crm']): 'Gmail' | 'Outlook' {
  const live = (p: string) => crm.connections.some((c) => c.provider === p && c.live && c.enabled)
  return live('Outlook') && !live('Gmail') ? 'Outlook' : 'Gmail'
}
