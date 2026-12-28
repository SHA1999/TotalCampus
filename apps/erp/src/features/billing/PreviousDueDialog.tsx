'use client'
import {
  classTitle,
  previousDuesLabel,
  type PreviousDueCommand,
  type StudentOption,
} from '@campus/contracts'
import { DatePicker } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { SearchSelect } from '@campus/workspace/features/forms/SearchSelect'
import { yearStart } from '@campus/workspace/lib/format'
import { ActionDialog, rupeeInput, toPaise } from '@campus/workspace/features/forms/shared'

// What a family owed before the school started here. It becomes a bill that is collected like any other.
export function PreviousDueDialog({
  today,
  close,
  done,
}: {
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title="Add previous dues"
      action="Add previous dues"
      close={close}
      submit={async (form, requestId) => {
        const text = (name: string) => String(form.get(name) ?? '')
        const body = {
          requestId,
          studentId: text('student'),
          label: text('label'),
          amount: toPaise(form.get('amount')),
          posted: text('posted'),
          due: text('due'),
        } satisfies PreviousDueCommand
        await request('erp/previous-dues', token, body)
        done()
      }}
    >
      <p className="full finance-copy">
        For fees that a family already owed before the school started using CampusWeave. They are
        added to what the family owes, and are not counted as income again.
      </p>
      <SearchSelect<StudentOption>
        path="erp/shop/students"
        name="student"
        label="Student"
        find="Find a student"
        empty="No students are enrolled yet."
        choice={(s) => ({
          value: s.id,
          label: `${s.name}, ${classTitle(s.grade)} (${s.admissionNo})`,
        })}
      />
      <label>
        What for
        <input name="label" required maxLength={60} defaultValue={previousDuesLabel} />
      </label>
      <label>
        Amount owed (₹)
        <input {...rupeeInput} name="amount" required />
      </label>
      <DatePicker
        label="Balance as on"
        name="posted"
        required
        today={today}
        defaultValue={yearStart(today)}
      />
      <DatePicker
        label="Was due on"
        name="due"
        required
        today={today}
        defaultValue={yearStart(today)}
      />
    </ActionDialog>
  )
}
