import type { FleetJob, FleetRollout } from '@campus/contracts'
import { time, when } from '@campus/workspace/lib/format'
import { plural } from '../shared/Shared'
import { jobLabel, titleOf } from './text'

export function StepList({ steps }: { steps: FleetJob['steps'] }) {
  if (!steps.length) return <p className="fleet-note">Nothing has happened here yet.</p>
  return (
    <ol className="fleet-steps">
      {steps.map((s) => (
        <li key={s.at + s.text}>
          <time dateTime={s.at}>{time(s.at)}</time>
          {s.text}
        </li>
      ))}
    </ol>
  )
}

export function History({ rollouts }: { rollouts: FleetRollout[] }) {
  if (!rollouts.length)
    return <p className="finance-empty">Updates and rollbacks that have ended appear here.</p>
  return (
    <ul className="fleet-history">
      {rollouts.map((r) => {
        const done = r.jobs.filter((j) => j.status === 'Done').length
        return (
          <li key={r.id}>
            <details>
              <summary>
                <b>{titleOf(r)}</b>
                <span>
                  {r.status === 'Cancelled' && 'Cancelled. '}
                  {done} of {plural(r.jobs.length, 'server')} done
                </span>
                <small>
                  {r.askedBy}, {when(r.askedAt)}
                </small>
              </summary>
              {r.reason && <p className="fleet-note">Reason: {r.reason}</p>}
              {r.jobs.map((j) => (
                <div key={j.id} className="fleet-past">
                  <h3>
                    {j.serverName}: {jobLabel[j.status].toLowerCase()}
                  </h3>
                  {j.error && <p className="fleet-error">{j.error}</p>}
                  {j.steps.length > 0 && <StepList steps={j.steps} />}
                </div>
              ))}
            </details>
          </li>
        )
      })}
    </ul>
  )
}
