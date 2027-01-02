import type { SchoolAccount } from '@campus/contracts'
import { pretty } from '@campus/workspace/lib/format'
import { daysBetween, plural } from '../shared/Shared'

export const overLimit = (x: SchoolAccount) =>
  x.plan?.studentLimit != null && x.students > x.plan.studentLimit
export const quiet = (x: SchoolAccount, today: string) =>
  !x.seen || daysBetween(x.seen, today) >= 14

// What someone should do something about, the most urgent first. A school appears once for each reason.
export function attention(schools: SchoolAccount[], today: string) {
  const found: { school: string; name: string; text: string; rank: number }[] = []
  const add = (x: SchoolAccount, rank: number, text: string) =>
    found.push({ school: x.school, name: x.name, text, rank })
  for (const x of schools) {
    if (x.status === 'Paused') add(x, 3, 'is paused. ' + x.reason.replace(/[.!?]?$/, '.'))
    if (x.status !== 'Trial' && x.status !== 'Active') continue
    if (x.status === 'Trial' && x.trialEnds) {
      const left = daysBetween(today, x.trialEnds)
      if (left < 0) add(x, 0, `finished its trial on ${pretty(x.trialEnds)}.`)
      else if (left <= 7)
        add(
          x,
          1,
          left ? `has ${plural(left, 'day')} of its trial left.` : 'finishes its trial today.',
        )
    }
    if (x.status === 'Active' && !x.plan)
      add(x, 2, 'is active without a plan, so it cannot be billed.')
    if (x.ownServer && !x.placed) add(x, 1, 'has no server yet. Set one up under Deployments.')
    if (overLimit(x))
      add(x, 2, `has ${plural(x.students, 'student')}. Its plan covers ${x.plan!.studentLimit}.`)
    // Who signs in on a school's own server is not known here.
    if (!x.ownServer && quiet(x, today))
      add(x, 4, x.seen ? `has not signed in since ${pretty(x.seen)}.` : 'has never signed in.')
  }
  return found.sort((a, b) => a.rank - b.rank)
}
