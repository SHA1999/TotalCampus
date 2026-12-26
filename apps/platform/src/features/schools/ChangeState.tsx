import type { SchoolAccount } from '@campus/contracts'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

export function ChangeState({
  account: x,
  status,
  close,
  done,
}: {
  account: SchoolAccount
  status: 'Active' | 'Paused' | 'Closed'
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [title, action, copy] = {
    Active:
      x.status === 'Trial'
        ? [
            'End the trial?',
            'Make active',
            'The school keeps everything it has. You can bill it from now on.',
          ]
        : [
            'Open the school again?',
            'Open school',
            'Staff and families can sign in again at once. All records are as they were.',
          ],
    Paused: [
      `Pause ${x.name}?`,
      'Pause school',
      'Staff, parents and students are stopped at their next click, and the public forms close. Nothing is deleted, and you can open it again at any time.',
    ],
    Closed: [
      `Close ${x.name}?`,
      'Close account',
      'It works like a pause, for a school that has left. Its records stay on the server. Only an owner can open it again.',
    ],
  }[status]
  return (
    <ActionDialog
      title={title}
      action={action}
      close={close}
      destructive={status !== 'Active'}
      submit={async (form) => {
        await request(`platform/schools/${x.school}/state`, token, {
          version: x.version,
          status,
          reason: String(form.get('reason') ?? '').trim(),
        })
        done()
      }}
    >
      <p className="full finance-copy">{copy}</p>
      {status !== 'Active' && (
        <label className="full">
          Reason, for your team
          <input name="reason" required maxLength={300} placeholder="Two invoices unpaid" />
        </label>
      )}
    </ActionDialog>
  )
}
