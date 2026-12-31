import type { FleetServer } from '@campus/contracts'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

export function RollBack({
  server: s,
  close,
  done,
}: {
  server: FleetServer
  close: () => void
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={`Roll ${s.name} back to ${s.previous}?`}
      action="Roll back"
      destructive
      close={close}
      submit={async (form, id) => {
        await request('platform/fleet/rollbacks', token, {
          id,
          server: s.id,
          expected: s.release,
          reason: String(form.get('reason') ?? '').trim(),
        })
        done('Rollback started')
      }}
    >
      <p className="full finance-copy">
        It starts within half a minute, without approval, and the school stays open. Nothing that
        was entered is lost, because the database stays as it is. Only this server changes.
      </p>
      <label className="full">
        Reason
        <input name="reason" required minLength={3} maxLength={200} autoComplete="off" />
      </label>
    </ActionDialog>
  )
}
