import { useState } from 'react'
import {
  newerThan,
  schoolApps,
  type Fleet,
  type FleetServer,
  type PlatformRole,
} from '@campus/contracts'
import { pretty, when } from '@campus/workspace/lib/format'
import { Backups, BackupState } from './Backups'
import { RollBack } from './RollBack'
import { ServerDialog } from './ServerDialog'
import { NewCode, RemoveServer } from './ServerCode'
import { appNames, hours } from './text'

const tone = { Waiting: 's2', Online: 's4', Unwell: 's5', Silent: 's5' } as const
const label = {
  Waiting: 'Not joined',
  Online: 'Online',
  Unwell: 'Not well',
  Silent: 'Not reporting',
} as const
type Action = { kind: 'edit' | 'backups' | 'back' | 'code' | 'remove'; server: FleetServer }

export function Servers({
  fleet,
  role,
  changed,
}: {
  fleet: Fleet
  role: PlatformRole | null
  changed: (message?: string) => void
}) {
  const [action, setAction] = useState<Action>()
  const { servers } = fleet
  const latest = fleet.releases.find((r) => !r.withdrawn)?.version
  const close = () => setAction(undefined)
  const done = (message: string) => {
    close()
    changed(message)
  }
  if (!servers.length)
    return (
      <p className="finance-empty">No servers yet. Each school gets its own, at any provider.</p>
    )
  return (
    <>
      <div className="table-wrap finance-table">
        <table>
          <thead>
            <tr>
              <th>Server</th>
              <th>Schools</th>
              <th>State</th>
              <th>Release</th>
              <th>Free</th>
              <th>Backups</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {servers.map((s) => {
              const failing = s.checks.filter((c) => !c.ok).map((c) => c.name)
              return (
                <tr key={s.id}>
                  <td className="wrap">
                    <strong>{s.name}</strong>
                    <small>
                      {s.environment === 'Test' ? 'Test server' : 'Live'}
                      {s.address && `, ${new URL(s.address).host}`}
                    </small>
                  </td>
                  <td data-label="Schools" className="wrap">
                    <div>
                      {s.schools.map((x) => x.name).join(', ') || 'None'}
                      <small>
                        {s.apps.length < schoolApps.length ? appNames(s.apps) : 'All apps'}
                        {s.running && [...s.running].sort().join() !== [...s.apps].sort().join()
                          ? ', changing now'
                          : ''}
                      </small>
                    </div>
                  </td>
                  <td data-label="State">
                    <div>
                      <span className={'badge ' + tone[s.state]}>
                        <i />
                        {label[s.state]}
                      </span>
                      {s.state === 'Unwell' && <small>{failing.join(', ')}</small>}
                      {s.state === 'Silent' && s.seen && <small>since {when(s.seen)}</small>}
                    </div>
                  </td>
                  <td data-label="Release">
                    <div>
                      {s.release ?? 'None'}
                      <small>
                        {s.release && latest && newerThan(latest, s.release)
                          ? `${latest} is out`
                          : s.slot && `in ${s.slot}`}
                      </small>
                    </div>
                  </td>
                  <td data-label="Free">
                    {s.diskFree !== null && (
                      <div>
                        <span data-low={s.diskFree < 15 || undefined} className="fleet-free">
                          {s.diskFree}% disk
                        </span>
                        {s.memoryFree !== null && (
                          <small>{(s.memoryFree / 1024).toFixed(1)} GB memory</small>
                        )}
                      </div>
                    )}
                  </td>
                  <td data-label="Backups" className="wrap">
                    <BackupState server={s} />
                  </td>
                  <td>
                    <div className="owner-row-actions">
                      {role !== 'Viewer' && s.kept.length > 0 && (
                        <button
                          className="text-action"
                          aria-label={'Roll back ' + s.name}
                          onClick={() => setAction({ kind: 'back', server: s })}
                        >
                          Roll back
                        </button>
                      )}
                      {role === 'Owner' && (
                        <button
                          className="text-action"
                          aria-label={'Backups of ' + s.name}
                          onClick={() => setAction({ kind: 'backups', server: s })}
                        >
                          Backups
                        </button>
                      )}
                      {role === 'Owner' && (
                        <button
                          className="text-action"
                          aria-label={'Edit ' + s.name}
                          onClick={() => setAction({ kind: 'edit', server: s })}
                        >
                          Edit
                        </button>
                      )}
                      {(s.window || s.holdUntil) && (
                        <small className="fleet-when">
                          {s.holdUntil
                            ? `No updates until ${pretty(s.holdUntil)}: ${s.holdReason}`
                            : `Updates ${hours(s.window!)}`}
                        </small>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {action?.kind === 'edit' && (
        <ServerDialog
          server={action.server}
          servers={servers}
          close={close}
          done={() => done('Server saved')}
          other={(kind) => setAction({ kind, server: action.server })}
        />
      )}
      {action?.kind === 'backups' && <Backups server={action.server} close={close} done={done} />}
      {action?.kind === 'back' && (
        <RollBack server={action.server} releases={fleet.releases} close={close} done={done} />
      )}
      {action?.kind === 'code' && (
        <NewCode server={action.server} close={close} made={() => changed()} />
      )}
      {action?.kind === 'remove' && (
        <RemoveServer server={action.server} close={close} done={done} />
      )}
    </>
  )
}
