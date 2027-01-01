import type { FleetRelease, FleetServer } from '@campus/contracts'
import { request } from '@campus/api-client'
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
  const fits = (r: FleetRelease) => s.oldest === null || r.migration >= s.oldest
  const first = kept.find((r) => fits(r) && !r.withdrawn) ?? kept.find(fits)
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
          release: String(form.get('release') ?? '') || undefined,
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
        <select name="release" required defaultValue={first?.version ?? ''}>
          {!first && <option value="">None of them works on the database as it is now</option>}
          {kept.map((r) => (
            <option key={r.version} value={r.version} disabled={!fits(r)}>
              {r.version}, built {pretty(r.built.slice(0, 10))}
              {!fits(r) ? ' (the database is too new for it)' : r.withdrawn ? ' (withdrawn)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="full">
        Reason
        <input name="reason" required minLength={3} maxLength={200} autoComplete="off" />
      </label>
    </ActionDialog>
  )
}
