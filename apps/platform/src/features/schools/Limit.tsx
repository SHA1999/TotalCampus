import type { SchoolAccount } from '@campus/contracts'
import { count } from '../shared/Shared'

// Students against what the plan covers. Going over is a reason to talk, so nothing is blocked.
export function Limit({ account: { students, plan } }: { account: SchoolAccount }) {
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
