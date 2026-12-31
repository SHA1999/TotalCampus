import { useState } from 'react'
import { newerThan, wavesOf, type Fleet, type FleetServer } from '@campus/contracts'
import { Checkbox, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { day, pretty } from '@campus/workspace/lib/format'
import { plural } from '../shared/Shared'

export function StartUpdate({
  fleet,
  close,
  done,
}: {
  fleet: Fleet
  close: () => void
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  const releases = fleet.releases.filter((r) => !r.withdrawn)
  const [version, setVersion] = useState(releases[0].version)
  const release = releases.find((r) => r.version === version)!
  const busy = new Set(
    fleet.rollouts
      .filter((r) => ['Waiting', 'Running', 'Paused'].includes(r.status))
      .flatMap((r) => r.jobs.filter((j) => ['Queued', 'Running'].includes(j.status)))
      .map((j) => j.server),
  )
  // Why a server cannot take this release now. The API checks the same again.
  const reason = (s: FleetServer) => {
    if (s.state === 'Waiting') return 'has not joined yet'
    if (s.state === 'Silent') return 'is not reporting'
    if (busy.has(s.id)) return 'is part of an open update'
    if (s.release === version) return 'runs it already'
    if (s.release && !newerThan(version, s.release)) return `runs ${s.release}`
    if (s.holdUntil && s.holdUntil >= day()) return `waits until ${pretty(s.holdUntil)}`
    if (s.oldest !== null && release.migration < s.oldest) return 'has a newer database'
  }
  const [left, setLeft] = useState<string[]>([])
  const able = fleet.servers.filter((s) => !reason(s))
  const chosen = able.filter((s) => !left.includes(s.id))
  const live = chosen.some((s) => s.environment === 'Live')
  return (
    <ActionDialog
      title="Update servers"
      action={live ? 'Ask for approval' : 'Start update'}
      size="wide"
      disabled={!chosen.length}
      close={close}
      submit={async (form, id) => {
        await request('platform/fleet/updates', token, {
          id,
          release: version,
          servers: chosen.map((s) => s.id),
          observe: Number(form.get('observe')),
        })
        done(live ? 'Update waits for approval' : 'Update started')
      }}
    >
      <label>
        Release
        <Select
          label="Release"
          value={version}
          onChange={setVersion}
          options={releases.map((r) => r.version)}
        />
        {release.notes && <small>{release.notes}</small>}
      </label>
      <label>
        Watch each group for (minutes)
        <input name="observe" type="number" required min={0} max={1440} defaultValue={15} />
        <small>If a server is not well in that time, the next group does not start.</small>
      </label>
      <fieldset className="full fleet-choice">
        <legend>Servers</legend>
        {fleet.servers.map((s) => {
          const why = reason(s)
          return (
            <label key={s.id} className="check">
              <Checkbox
                checked={!why && !left.includes(s.id)}
                disabled={!!why}
                onCheckedChange={(on) =>
                  setLeft((l) => (on === true ? l.filter((id) => id !== s.id) : [...l, s.id]))
                }
              />
              <span>
                {s.name}
                <small>
                  {why ?? (s.release ? `from ${s.release}` : 'first release')}
                  {s.environment === 'Test' && ', test server'}
                </small>
              </span>
            </label>
          )
        })}
      </fieldset>
      <p className="full finance-copy" role="status">
        {chosen.length
          ? wavesOf(chosen)
              .map(
                (w, i) =>
                  `Group ${i + 1}: ${w.length <= 3 ? w.map((s) => s.name).join(', ') : plural(w.length, 'server')}.`,
              )
              .join(' ')
          : 'No server can take this release now.'}
        {live && ' An owner approves an update of live servers before it starts.'}
      </p>
    </ActionDialog>
  )
}
