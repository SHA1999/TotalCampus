import type { CRMData } from './records'
import type { Enquiry } from '@campus/contracts'

// How likely an open lead is to join, from 0 to 100, with the reasons. Admitted and lost leads have none.
// Every lead starts here, before its reasons add or take points.
const start = 20
export function leadScore(e: Enquiry, data: CRMData) {
  if (e.stage === 'Admitted' || e.stage === 'Lost') return null
  const { crm } = data
  const reasons: [string, number][] = []
  const add = (why: string, points: number) => points && reasons.push([why, points])
  const temperature = e.profile?.temperature ?? 'Unrated'
  add(temperature + ' lead', { Hot: 30, Warm: 15, Cold: -10, Unrated: 0 }[temperature])
  add(
    'Stage ' + e.stage,
    ({ New: 0, Contacted: 10, 'Visit scheduled': 20, Applied: 30 } as Record<string, number>)[
      e.stage
    ] ?? 0,
  )
  if (e.source === 'Referral' || e.source === 'Walk-in')
    add('Came by ' + e.source.toLowerCase(), 10)
  const log = crm.log.filter((l) => l.lead === e.id)
  const replies = log.filter((l) => l.direction === 'Inbound').length
  if (replies)
    add(
      replies + (replies === 1 ? ' reply' : ' replies') + ' from the family',
      Math.min(20, replies * 10),
    )
  const visits = crm.visits.filter((v) => v.lead === e.id)
  if (visits.some((v) => v.status === 'Attended')) add('Visited the school', 20)
  if (visits.some((v) => v.status === 'No show')) add('Missed a visit', -10)
  const last = Math.max(Date.parse(e.updated), ...log.map((l) => Date.parse(l.created)))
  const days = (Date.now() - last) / 86400000
  if (days <= 7) add('Active this week', 10)
  else if (days > 30) add('Quiet for a month', -15)
  if (e.followUp && e.followUp < new Date().toISOString().slice(0, 10))
    add('Follow-up overdue', -10)
  if (e.phone && e.email) add('Phone and email known', 5)
  const score = Math.max(0, Math.min(100, start + reasons.reduce((s, r) => s + r[1], 0)))
  // Nobody has rated, met or heard from this family, so a low score says nothing about them yet.
  const unknown =
    e.stage === 'New' &&
    temperature === 'Unrated' &&
    !replies &&
    !visits.some((v) => v.status !== 'Scheduled')
  const label =
    score >= 70 ? 'Likely' : score >= 40 ? 'Possible' : unknown ? 'Too early to tell' : 'Unlikely'
  return { score, start, label, reasons }
}
