import { useState } from 'react'
import type { BackupSettings, FleetServer } from '@campus/contracts'
import { Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { when } from '@campus/workspace/lib/format'
import { backupFrom, KeepDays, StoreFields } from './Store'

const tone = { Off: 's5', Starting: 's2', Working: 's4', Failing: 's5' } as const
const label = {
  Off: 'No backups',
  Starting: 'Starting',
  Working: 'Backed up',
  Failing: 'Failing',
} as const

// One line for the list of servers.
export function BackupState({ server: s }: { server: FleetServer }) {
  const state = s.backup?.state ?? 'Off'
  return (
    <div>
      <span className={'badge ' + tone[state]}>
        <i />
        {label[state]}
      </span>
      {state === 'Off' && <small>only on the server itself</small>}
      {state === 'Failing' && <small>{s.backup!.problem}</small>}
      {state === 'Working' && <small>up to {when(s.backup!.until ?? s.backup!.last!)}</small>}
    </div>
  )
}

export function Backups({
  server: s,
  close,
  done,
}: {
  server: FleetServer
  close: () => void
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  const b = s.backup
  const [on, setOn] = useState(!b || b.state !== 'Off' ? 'on' : 'off')
  const [error, setError] = useState('')
  const download = async () => {
    setError('')
    try {
      const file = await request<BackupSettings>(
        `platform/fleet/servers/${s.id}/recovery`,
        token,
        {},
      )
      const link = document.createElement('a')
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }),
      )
      link.download = `${file.prefix.split('/')[1]}-recovery.json`
      link.click()
      URL.revokeObjectURL(link.href)
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <ActionDialog
      title={'Backups of ' + s.name}
      action="Save backups"
      size="wide"
      close={close}
      submit={async (form) => {
        await request(`platform/fleet/servers/${s.id}/backups`, token, {
          expected: b?.revision ?? null,
          store: on === 'on' ? backupFrom(form) : null,
        })
        done(on === 'on' ? 'Backups saved. The server starts with a full copy' : 'Backups stopped')
      }}
    >
      {b && b.state !== 'Off' && (
        <dl className="full fleet-facts">
          <div>
            <dt>Every change up to</dt>
            <dd>{b.until ? when(b.until) : 'Not yet'}</dd>
          </div>
          <div>
            <dt>Last full copy</dt>
            <dd>{b.last ? when(b.last) : 'Not yet'}</dd>
          </div>
          <div>
            <dt>Last restore test</dt>
            <dd>{b.tested ? when(b.tested) : 'Not yet'}</dd>
          </div>
          <div>
            <dt>Kept at</dt>
            <dd>{b.place}</dd>
          </div>
        </dl>
      )}
      {b?.problem && (
        <p className="full fleet-error" role="alert">
          {b.problem}
        </p>
      )}
      <label className="full">
        Database backups
        <Select
          label="Database backups"
          value={on}
          onChange={setOn}
          options={[
            { value: 'on', label: 'In an S3 store that I choose' },
            { value: 'off', label: 'None away from the server' },
          ]}
        />
        <small>
          {on === 'on'
            ? 'A full copy each day and every change within about five minutes, encrypted on the server first. Once a week the server rebuilds the newest copy to test it.'
            : 'If the server is lost, everything entered since it was set up is lost with it. Copies that are already in the store stay there.'}
        </small>
      </label>
      {on === 'on' && (
        <>
          <StoreFields name="backups" what="backups" known={b ?? undefined} />
          <KeepDays days={b?.keepDays} />
        </>
      )}
      {b && (
        <div className="full fleet-recovery">
          <p className="finance-copy">
            The recovery file opens the backups even if this portal is lost. Keep it in a password
            manager. Whoever has it can read the school’s records.
          </p>
          <button type="button" className="text-action" onClick={() => void download()}>
            Download recovery file
          </button>
          {error && (
            <p className="fleet-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </ActionDialog>
  )
}
