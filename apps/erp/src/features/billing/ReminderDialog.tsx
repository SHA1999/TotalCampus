'use client'
import type { FeeReminderCommand, FeeReminders } from '@campus/contracts'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { exactMoney } from '@campus/workspace/lib/format'
import { ActionDialog } from '@campus/workspace/features/forms/shared'

const families = (n: number) => `${n} ${n === 1 ? 'family' : 'families'}`

function told({ sent, already, unreachable }: FeeReminders) {
  const parts = [
    sent && `${families(sent)} reminded`,
    already && `${families(already)} already reminded today`,
    unreachable &&
      `${families(unreachable)} could not be reached (no verified guardian, or the alert is off)`,
  ]
  return parts.filter(Boolean).join(', ')
}

export type Reminder = { bills: string[]; amount: number; students: string[] }

export function ReminderDialog({
  bills,
  amount,
  students,
  close,
  done,
}: Reminder & { close: () => void; done: (message: string) => void }) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title="Send fee reminder"
      action={students.length === 1 ? 'Send reminder' : `Send ${students.length} reminders`}
      close={close}
      submit={async () => {
        const body = { bills } satisfies FeeReminderCommand
        done(told(await request<FeeReminders>('erp/fee-reminders', token, body)))
      }}
    >
      <p className="full finance-copy">
        {students.length === 1
          ? `The family of ${students[0]} is reminded to pay ${exactMoney(amount)}.`
          : `The families of ${students.length} students are reminded to pay ${exactMoney(amount)} in all. Each family sees only its own fees.`}
      </p>
      <p className="full finance-copy">
        The reminder goes to verified guardians by the ways that are turned on for “Fee due” in
        Notifications. A student’s family gets at most one reminder a day.
      </p>
    </ActionDialog>
  )
}
