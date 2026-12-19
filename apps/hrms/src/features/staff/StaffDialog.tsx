'use client'
import type { EmployeeCommand, StaffDirectory, StaffMember } from '@campus/contracts'
import { DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'

const unlinked = 'none'

export function StaffDialog({
  person,
  directory,
  close,
  done,
}: {
  person?: StaffMember
  directory: StaffDirectory
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const taken = new Set(directory.staff.filter((s) => s.id !== person?.id).map((s) => s.login))
  const logins = directory.logins.filter((l) => !taken.has(l.login))
  // Keep a linked sign-in in the list after it is turned off.
  if (person?.login && !logins.some((l) => l.login === person.login))
    logins.push({ login: person.login, name: person.name + ' (inactive)' })
  return (
    <ActionDialog
      title={person ? 'Edit staff member' : 'New staff member'}
      action="Save staff member"
      close={close}
      submit={async (form, id) => {
        const text = (name: string) => String(form.get(name) ?? '')
        const login = text('login')
        const body = {
          id: person?.id ?? id,
          code: text('code'),
          name: text('name'),
          designation: text('designation'),
          department: text('department'),
          joined: text('joined'),
          left: text('left') || null,
          login: login === unlinked ? null : login,
          version: person?.version ?? 0,
        } satisfies EmployeeCommand
        await request('hrms/staff', token, body)
        done()
      }}
    >
      <label>
        Full name
        <input name="name" required minLength={2} maxLength={80} defaultValue={person?.name} />
      </label>
      <label>
        Staff number
        <input
          name="code"
          required
          maxLength={20}
          pattern="[A-Za-z0-9][A-Za-z0-9\/\-]*"
          data-pattern-message="Use letters, numbers, / and -, such as T-014."
          defaultValue={person?.code}
        />
      </label>
      <label>
        Role
        <input
          name="designation"
          required
          minLength={2}
          maxLength={60}
          placeholder="Primary teacher"
          defaultValue={person?.designation}
        />
      </label>
      <label>
        Department
        <input
          name="department"
          required
          minLength={2}
          maxLength={60}
          placeholder="Primary"
          defaultValue={person?.department}
        />
      </label>
      <DatePicker
        label="Joined"
        name="joined"
        required
        today={directory.today}
        defaultValue={person?.joined ?? directory.today}
      />
      <DatePicker
        label="Last day (optional)"
        name="left"
        today={directory.today}
        defaultValue={person?.left}
      />
      <label className="full">
        Sign-in
        <Select
          name="login"
          label="Sign-in"
          defaultValue={person?.login ?? unlinked}
          options={[
            { value: unlinked, label: 'Not linked' },
            ...logins.map((l) => ({ value: l.login, label: `${l.name} (${l.login})` })),
          ]}
        />
        <small>
          With the Employee role, this sign-in can see its own leave and payslips in My HR.
        </small>
      </label>
    </ActionDialog>
  )
}
