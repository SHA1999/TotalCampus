'use client'
import {
  employmentTypes,
  staffCategories,
  type EmployeeCommand,
  type StaffDirectory,
  type StaffMember,
} from '@campus/contracts'
import { DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { branchOptions, useBranches } from '@campus/workspace/features/branches/Branches'
import { ActionDialog } from '@campus/workspace/features/forms/shared'

const unlinked = 'none'
const choices = (values: readonly string[]) => [
  { value: '', label: 'Not set' },
  ...values.map((value) => ({ value, label: value })),
]
// The words that are already in use, offered while somebody types.
export const Suggestions = ({ id, values }: { id: string; values: string[] }) => (
  <datalist id={id}>
    {[...new Set(values)]
      .sort((a, b) => a.localeCompare(b))
      .map((x) => (
        <option key={x} value={x} />
      ))}
  </datalist>
)
// Everyone this person can report to.
export function managerOptions(
  directory: StaffDirectory,
  person?: StaffMember,
  manager?: string | null,
) {
  const managers = directory.staff
    .filter((s) => s.id !== person?.id && (!s.left || s.left >= directory.today))
    .map((s) => ({ value: s.id, label: `${s.name} (${s.code})` }))
  if (person?.managerId && !managers.some((m) => m.value === person.managerId))
    managers.push({ value: person.managerId, label: manager ?? 'Current manager' })
  return [{ value: '', label: 'Nobody' }, ...managers]
}

export function StaffDialog({
  person,
  manager,
  directory,
  close,
  done,
}: {
  person?: StaffMember
  // The name of the current manager, who can be at a branch this list does not show.
  manager?: string | null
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
  const { branches, limited, several, mine } = useBranches()
  return (
    <ActionDialog
      size="wide"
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
          category: (text('category') || null) as EmployeeCommand['category'],
          employment: (text('employment') || null) as EmployeeCommand['employment'],
          // Not sent in a school with one branch, where the server knows the answer.
          ...(several ? { branchId: text('branch') || null } : {}),
          managerId: text('manager') || null,
          probationEnds: text('probationEnds') || null,
          confirmedOn: text('confirmedOn') || null,
          workPhone: text('workPhone'),
          workEmail: text('workEmail'),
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
          list="staff-roles"
          defaultValue={person?.designation}
        />
        <Suggestions id="staff-roles" values={directory.staff.map((s) => s.designation)} />
      </label>
      <label>
        Department
        <input
          name="department"
          required
          minLength={2}
          maxLength={60}
          placeholder="Primary"
          list="staff-departments"
          defaultValue={person?.department}
        />
        <Suggestions id="staff-departments" values={directory.staff.map((s) => s.department)} />
      </label>
      <label>
        Category
        <Select
          name="category"
          label="Category"
          defaultValue={person?.category ?? ''}
          options={choices(staffCategories)}
        />
      </label>
      <label>
        Employment type
        <Select
          name="employment"
          label="Employment type"
          defaultValue={person?.employment ?? ''}
          options={choices(employmentTypes)}
        />
      </label>
      {several && (
        <label>
          Branch
          <Select
            name="branch"
            label="Branch"
            defaultValue={person ? (person.branchId ?? '') : limited ? mine[0]?.id : ''}
            options={[
              ...(limited ? [] : [{ value: '', label: 'Whole school' }]),
              ...branchOptions(branches, person?.branchId),
            ]}
          />
        </label>
      )}
      <label>
        Reports to
        <Select
          name="manager"
          label="Reports to"
          defaultValue={person?.managerId ?? ''}
          options={managerOptions(directory, person, manager)}
        />
      </label>
      <label>
        Work phone (optional)
        <input name="workPhone" type="tel" maxLength={20} defaultValue={person?.workPhone} />
      </label>
      <label>
        Work email (optional)
        <input name="workEmail" type="email" maxLength={254} defaultValue={person?.workEmail} />
      </label>
      <DatePicker
        label="Joined"
        name="joined"
        required
        today={directory.today}
        defaultValue={person?.joined ?? directory.today}
      />
      <DatePicker
        label="Probation ends (optional)"
        name="probationEnds"
        today={directory.today}
        defaultValue={person?.probationEnds}
      />
      <DatePicker
        label="Confirmed on (optional)"
        name="confirmedOn"
        today={directory.today}
        defaultValue={person?.confirmedOn}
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
          With the Employee role, this sign-in can see its own leave and payslips in My HR. It turns
          off by itself after the last day.
        </small>
      </label>
    </ActionDialog>
  )
}
