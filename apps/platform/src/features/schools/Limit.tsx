import type { SchoolAccount } from '@campus/contracts'
import { pretty } from '@campus/workspace/lib/format'
import { count, plural } from '../shared/Shared'

// Students against what the plan covers. Going over is a reason to talk, so nothing is blocked.
export function Limit({ account: { students, plan, ownServer } }: { account: SchoolAccount }) {
  if (ownServer) return <span>Not counted here</span>
  const limit = plan?.studentLimit
  return (
    <div className="owner-limit" data-over={(limit != null && students > limit) || undefined}>
      <b>{count(students)}</b>
      {limit != null && (
        <>
          <span>of {count(limit)}</span>
          <i
            aria-hidden
            style={{ '--used': Math.min(1, students / limit) } as React.CSSProperties}
          />
        </>
      )}
    </div>
  )
}

// How many of the people with an account used it in the last 7 days.
export function Use({ account: x }: { account: SchoolAccount }) {
  if (x.ownServer) return <span>{x.placed ? 'On its own server' : 'No server yet'}</span>
  const people = x.staff + x.families
  return (
    <div className="owner-limit">
      <b>{count(x.activeWeek)}</b>
      <span>of {plural(people, 'person', 'people')}</span>
      <i
        aria-hidden
        style={{ '--used': Math.min(1, x.activeWeek / Math.max(1, people)) } as React.CSSProperties}
      />
      {!x.activeWeek && x.seen && <small>Last used {pretty(x.seen)}</small>}
    </div>
  )
}
