import type { FleetRelease, FleetServer } from '@campus/contracts'
import { request } from '@campus/api-client'
import { Select } from '@campus/ui'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { pretty } from '@campus/workspace/lib/format'

export function RollBack({
  server: s,
  releases,
  close,
  done,
}: {
  server: FleetServer
  releases: FleetRelease[]
  close: () => void
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  const kept = s.kept.flatMap((version) => releases.find((r) => r.version === version) ?? [])
  // A release from before a database change that it does not know cannot be opened again.
  const fitting = kept.filter((r) => s.oldest === null || r.migration >= s.oldest)
  const tooOld = kept.filter((r) => !fitting.includes(r)).map((r) => r.version)
  return (
    <ActionDialog
      title={`Roll ${s.name} back`}
      action="Roll back"
      destructive
      close={close}
      submit={async (form, id) => {
        await request('platform/fleet/rollbacks', token, {
          id,
          server: s.id,
          expected: s.release,
          release: form.get('release') || undefined,
          reason: String(form.get('reason') ?? '').trim(),
        })
        done('Rollback started')
      }}
    >
      <p className="full finance-copy">
        It runs {s.release} now. The change starts within half a minute, without approval, and the
        school stays open. Nothing that was entered is lost, because the database stays as it is.
        Only this server changes.
      </p>
      <label className="full">
        Go back to
        <Select
          label="Go back to"
          name="release"
          required
          placeholder={fitting.length ? undefined : 'No release works on this database'}
          defaultValue={(fitting.find((r) => !r.withdrawn) ?? fitting[0])?.version}
          options={fitting.map((r) => ({
            value: r.version,
            label: `${r.version}, built ${pretty(r.built.slice(0, 10))}${r.withdrawn ? ' (withdrawn)' : ''}`,
          }))}
        />
        {tooOld.length > 0 && (
          <small>
            The database is too new for {tooOld.join(', ')}. Correct it with a new release.
          </small>
        )}
      </label>
      <label className="full">
        Reason
        <input name="reason" required minLength={3} maxLength={200} autoComplete="off" />
      </label>
    </ActionDialog>
  )
}
