'use client'
import {
  moveKinds,
  type StaffDirectory,
  type StaffMoveCommand,
  type StaffProfile,
} from '@campus/contracts'
import { DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { branchOptions, useBranches } from '@campus/workspace/features/branches/Branches'
import { ActionDialog, useReport } from '@campus/workspace/features/forms/shared'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { managerOptions, Suggestions } from './StaffDialog'

export function MoveDialog({
  data,
  close,
  done,
}: {
  data: StaffProfile
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const { data: directory, error } = useReport<StaffDirectory>('hrms/staff')
  const { branches, limited, several } = useBranches()
  if (error && !directory) return <div role="alert">{error}</div>
  if (!directory) return <LoadingOverlay />
  const person = data.employee
  return (
    <ActionDialog
      title={'Promote or transfer ' + person.name}
      action="Save change"
      size="wide"
      close={close}
      submit={async (form, id) => {
        const text = (field: string) => String(form.get(field) ?? '').trim()
        const body = {
          id,
          kind: text('kind') as StaffMoveCommand['kind'],
          effective: text('effective'),
          designation: text('designation'),
          department: text('department'),
          ...(several ? { branchId: text('branch') || null } : {}),
          managerId: text('manager') || null,
          note: text('note'),
          version: person.version,
        } satisfies StaffMoveCommand
        await request(`hrms/staff/${person.id}/moves`, token, body)
        done()
      }}
    >
      <label>
        Change
        <Select name="kind" label="Change" defaultValue="Promotion" options={[...moveKinds]} />
      </label>
      <DatePicker
        label="Starts on"
        name="effective"
        required
        today={data.today}
        max={data.today}
        defaultValue={data.today}
      />
      <label>
        New role
        <input
          name="designation"
          required
          minLength={2}
          maxLength={60}
          list="staff-roles"
          defaultValue={person.designation}
        />
        <Suggestions id="staff-roles" values={directory.staff.map((s) => s.designation)} />
      </label>
      <label>
        New department
        <input
          name="department"
          required
          minLength={2}
          maxLength={60}
          list="staff-departments"
          defaultValue={person.department}
        />
        <Suggestions id="staff-departments" values={directory.staff.map((s) => s.department)} />
      </label>
      {several && (
        <label>
          New branch
          <Select
            name="branch"
            label="New branch"
            defaultValue={person.branchId ?? ''}
            options={[
              ...(limited ? [] : [{ value: '', label: 'Whole school' }]),
              ...branchOptions(branches, person.branchId),
            ]}
          />
        </label>
      )}
      <label>
        Reports to
        <Select
          name="manager"
          label="Reports to"
          defaultValue={person.managerId ?? ''}
          options={managerOptions(directory, person, data.manager)}
        />
      </label>
      <label className="full">
        Note (optional)
        <input name="note" maxLength={300} placeholder="Letter HR/2026/14" />
        <small>
          The person can read it in My HR. Pay does not change by itself: set a new salary in
          Payroll.
        </small>
      </label>
    </ActionDialog>
  )
}
