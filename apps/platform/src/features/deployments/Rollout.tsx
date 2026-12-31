import { useState } from 'react'
import type { FleetRollout, FleetServer, PlatformRole, RolloutAction } from '@campus/contracts'
import { Button, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { when } from '@campus/workspace/lib/format'
import { plural } from '../shared/Shared'
import { StepList } from './History'
import { groups, hours, jobLabel, jobTone, titleOf } from './text'

const said: Record<RolloutAction, string> = {
  approve: 'Update approved',
  pause: 'Update paused',
  resume: 'Update continues',
  retry: 'Trying again',
  skip: 'Continuing without the servers that failed',
  cancel: 'Update cancelled',
}

// One open update: how far it is, group by group, and what may be done with it now.
export function Rollout({
  rollout: r,
  servers,
  role,
  changed,
}: {
  rollout: FleetRollout
  servers: FleetServer[]
  role: PlatformRole | null
  changed: (message: string) => void
}) {
  const { token } = useWorkspace()
  const { working, run } = useWork()
  const [asking, setAsking] = useState<'pause' | 'cancel'>()
  const [error, setError] = useState('')
  const send = (action: RolloutAction, reason = '') =>
    request('platform/fleet/updates/' + r.id, token, { version: r.version, action, reason })
  const act = (action: RolloutAction) =>
    void run(action, async () => {
      setError('')
      try {
        await send(action)
        changed(said[action])
      } catch (err) {
        setError((err as Error).message)
      }
    })
  const press = (action: RolloutAction, text: string, busy: string, second = false) => (
    <Button
      variant={second ? 'secondary' : 'default'}
      disabled={!!working}
      onClick={() => act(action)}
    >
      {working === action ? <Working>{busy}</Working> : text}
    </Button>
  )
  const failed = r.jobs.some((j) => j.status === 'Failed')
  const waves = groups(r)
  const finished = r.jobs.filter((j) => j.status === 'Done').length
  return (
    <section
      className="panel fleet-rollout"
      aria-labelledby={'rollout-' + r.id}
      data-state={r.status}
    >
      <header>
        <div>
          <h2 id={'rollout-' + r.id}>{titleOf(r)}</h2>
          <p role="status">{progress(r, servers, finished)}</p>
        </div>
        {role !== 'Viewer' && (
          <div className="finance-actions">
            {r.status !== 'Waiting' ? null : r.mayApprove ? (
              press('approve', 'Approve and start', 'Approving…')
            ) : (
              <span className="fleet-note">An owner has to approve this</span>
            )}
            {r.status === 'Paused' && failed && (
              <>
                {press('skip', 'Leave them out', 'Leaving out…', true)}
                {press('retry', 'Try again', 'Trying again…')}
              </>
            )}
            {r.status === 'Paused' && !failed && press('resume', 'Continue', 'Continuing…')}
            {r.status === 'Running' && r.kind === 'Update' && (
              <Button variant="secondary" disabled={!!working} onClick={() => setAsking('pause')}>
                Pause
              </Button>
            )}
            <button className="text-action owner-danger" onClick={() => setAsking('cancel')}>
              Cancel
            </button>
          </div>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      <ol className="fleet-waves">
        {waves.map(({ wave, jobs }) => (
          <li
            key={wave}
            aria-label={'Group ' + wave}
            data-begun={jobs.some((j) => j.status !== 'Queued') || undefined}
            data-failed={jobs.some((j) => j.status === 'Failed') || undefined}
          >
            <h3>
              Group {wave}
              <small>{plural(jobs.length, 'server')}</small>
            </h3>
            <ul>
              {jobs.map((j) => (
                <li key={j.id}>
                  <details>
                    <summary>
                      <b>{j.serverName}</b>
                      <span className={'badge ' + jobTone[j.status]}>
                        <i />
                        {jobLabel[j.status]}
                      </span>
                      {j.status === 'Running' && j.steps.length > 0 && (
                        <small>{j.steps.at(-1)!.text}</small>
                      )}
                      {j.error && <small className="fleet-error">{j.error}</small>}
                    </summary>
                    <StepList steps={j.steps} />
                  </details>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <p className="fleet-note">
        Asked by {r.askedBy}, {when(r.askedAt)}
        {r.approvedBy && `. Approved by ${r.approvedBy}`}
        {waves.length > 1 &&
          (r.observe
            ? `. Each group runs for ${plural(r.observe, 'minute')} before the next one starts`
            : '. Groups follow each other at once')}
        .
      </p>
      {asking && (
        <ActionDialog
          title={asking === 'pause' ? 'Pause this update?' : 'Cancel this update?'}
          action={asking === 'pause' ? 'Pause update' : 'Cancel update'}
          destructive={asking === 'cancel'}
          close={() => setAsking(undefined)}
          submit={async (form) => {
            await send(asking, String(form.get('reason') ?? '').trim())
            setAsking(undefined)
            changed(said[asking])
          }}
        >
          <p className="full finance-copy">
            {asking === 'pause'
              ? 'No other server starts. One that has begun finishes first, so it is never left half done.'
              : 'Servers that are done keep the new release. One that has begun finishes first, and the others stay as they are.'}
          </p>
          <label className="full">
            Reason, for your team
            <input name="reason" maxLength={200} autoComplete="off" />
          </label>
        </ActionDialog>
      )}
    </section>
  )
}

function progress(r: FleetRollout, servers: FleetServer[], finished: number) {
  const all = plural(r.jobs.length, 'server')
  if (r.status === 'Waiting') return `${all}, in ${plural(groups(r).length, 'group')}. Not started.`
  if (r.status === 'Paused') return `Paused after ${finished} of ${all}. ${r.reason}`
  const waits = r.jobs.filter((j) => j.status === 'Queued')
  if (r.jobs.some((j) => j.status === 'Running')) return `${finished} of ${all} done.`
  if (!waits.length) return `${all} done. Watching for ${plural(r.observe, 'minute')}.`
  // Says what everyone is waiting for, so that a quiet page is not a puzzle.
  const next = servers.find((s) => s.id === waits[0].server)
  const why = next?.holdUntil
    ? `${next.name} takes no updates for now.`
    : next?.window && r.kind === 'Update'
      ? `${next.name} takes updates ${hours(next.window)}.`
      : finished
        ? 'The next group starts when this one has run well for long enough.'
        : 'It starts when the server next asks for work, within half a minute.'
  return `${finished} of ${all} done. ${why}`
}
