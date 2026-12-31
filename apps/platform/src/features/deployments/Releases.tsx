import { useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { newerThan, type Fleet, type FleetRelease, type PlatformRole } from '@campus/contracts'
import { Button, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { pretty } from '@campus/workspace/lib/format'

export function Releases({
  fleet,
  role,
  changed,
}: {
  fleet: Fleet
  role: PlatformRole | null
  changed: (message: string) => void
}) {
  const { token } = useWorkspace()
  const { working, run } = useWork()
  const [error, setError] = useState('')
  const [leaving, setLeaving] = useState<FleetRelease>()
  const picker = useRef<HTMLInputElement>(null)
  const { releases, servers } = fleet
  const add = (file: File) =>
    run('add', async () => {
      setError('')
      try {
        let made: { manifest?: unknown; signature?: unknown }
        try {
          made = JSON.parse(file.size < 20000 ? await file.text() : '')
        } catch {
          throw Error('This is not a release file.')
        }
        const { manifest, signature } = made
        await request('platform/fleet/releases', token, { manifest, signature })
        changed('Release added')
      } catch (err) {
        setError((err as Error).message)
      }
    })
  return (
    <>
      {role === 'Owner' && (
        <div className="fleet-add">
          <p>
            {fleet.signing
              ? 'Add the signed file that the build made. Servers refuse a release without your signature.'
              : 'Put the public release key on this server first. The guide in docs/fleet.md says how.'}
          </p>
          <input
            ref={picker}
            type="file"
            accept=".json,application/json"
            hidden
            aria-label="Release file"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void add(file)
            }}
          />
          <Button
            variant="secondary"
            disabled={!fleet.signing || !!working}
            onClick={() => picker.current?.click()}
          >
            {working ? (
              <Working>Adding…</Working>
            ) : (
              <>
                <Plus size={16} />
                Add release
              </>
            )}
          </Button>
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      {releases.length ? (
        <div className="table-wrap finance-table">
          <table>
            <thead>
              <tr>
                <th>Release</th>
                <th>Built</th>
                <th>Runs on</th>
                <th>Way back</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {releases.map((r) => {
                const on = servers.filter((s) => s.release === r.version)
                const back = releases.filter(
                  (x) => newerThan(r.version, x.version) && x.migration >= r.oldest,
                )
                return (
                  <tr key={r.version}>
                    <td className="wrap">
                      <strong>{r.version}</strong>{' '}
                      {r.withdrawn && <span className="badge s5">Withdrawn</span>}
                      <small>{r.withdrawn ?? r.notes}</small>
                    </td>
                    <td data-label="Built">
                      <div>
                        {pretty(r.built, true)}
                        <small>{r.commit.slice(0, 7)}</small>
                      </div>
                    </td>
                    <td data-label="Runs on" className="wrap">
                      <div>{on.map((s) => s.name).join(', ') || 'No server'}</div>
                    </td>
                    <td data-label="Way back">
                      {back.length ? `To ${back.at(-1)!.version}` : 'None'}
                    </td>
                    <td>
                      {role === 'Owner' && !r.withdrawn && (
                        <button
                          className="text-action"
                          aria-label={'Withdraw ' + r.version}
                          onClick={() => setLeaving(r)}
                        >
                          Withdraw
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="finance-empty">No releases yet.</p>
      )}
      {leaving && (
        <ActionDialog
          title={`Withdraw ${leaving.version}?`}
          action="Withdraw release"
          destructive
          close={() => setLeaving(undefined)}
          submit={async (form) => {
            await request(`platform/fleet/releases/${leaving.version}/withdraw`, token, {
              reason: String(form.get('reason') ?? '').trim(),
            })
            setLeaving(undefined)
            changed('Release withdrawn')
          }}
        >
          <p className="full finance-copy">
            Nobody can install it any more, and an update to it stops. Servers that run it keep it
            until you roll them back. This cannot be undone.
          </p>
          <label className="full">
            Reason
            <input name="reason" required minLength={3} maxLength={200} autoComplete="off" />
          </label>
        </ActionDialog>
      )}
    </>
  )
}
