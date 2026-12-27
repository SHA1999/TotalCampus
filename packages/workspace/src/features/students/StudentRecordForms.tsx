import { useState, type ReactNode } from 'react'
import {
  type GuardianOption,
  type GuardianRecord,
  type PortalLogin,
  type StudentRecord,
  type StudentRecordCommand,
  bloodGroups,
  categories,
  genders,
  ownAdmissionNo,
  contactEmail,
  contactPhone,
} from '@campus/contracts'
import { Button, DatePicker, Form, Select } from '@campus/ui'
import { day } from '../../lib/format'
import { useWorkspace } from '../../layouts/workspace'
import { draftParent, ParentName, parentValue } from '../families/ParentFields'
import { SearchSelect } from '../forms/SearchSelect'

const optional = (list: readonly string[]) => [
  { value: '', label: 'Not recorded' },
  ...list.map((x) => ({ value: x, label: x })),
]

type WithoutRequestId<C> = C extends { requestId: string } ? Omit<C, 'requestId'> : never
export type RecordChange = WithoutRequestId<StudentRecordCommand>

type Actions = {
  busy: boolean
  cancel: () => void
  save: (change: RecordChange, message: string) => Promise<void>
  reportError: (message: string) => void
}

function value(form: FormData, field: string) {
  return String(form.get(field) ?? '').trim()
}

function RecordForm({
  busy,
  cancel,
  action,
  submit,
  children,
  disabled,
}: {
  busy: boolean
  disabled?: boolean
  cancel: () => void
  action: string
  submit: (form: FormData) => void
  children: ReactNode
}) {
  return (
    <Form
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) submit(new FormData(event.currentTarget))
      }}
    >
      <fieldset disabled={busy}>
        <div className="grid student-dialog-grid record-form-grid">{children}</div>
      </fieldset>
      <footer>
        <Button type="button" variant="secondary" disabled={busy} onClick={cancel}>
          Cancel
        </Button>
        <Button disabled={busy || disabled}>{busy ? 'Saving…' : action}</Button>
      </footer>
    </Form>
  )
}

export function EditStudentDetails({
  student,
  busy,
  cancel,
  save,
  reportError,
}: Actions & { student: StudentRecord }) {
  const { details } = student
  const [mother, setMother] = useState(draftParent(student.parents.mother))
  const [father, setFather] = useState(draftParent(student.parents.father))
  const { ownAdmissionNumbers } = useWorkspace().data.rules
  // A number given earlier can still be removed after the setting is turned off.
  const numbered = ownAdmissionNumbers || !!student.ownAdmissionNo
  return (
    <RecordForm
      busy={busy}
      cancel={cancel}
      action="Save student details"
      submit={(form) => {
        const name = value(form, 'name')
        const birthDate = value(form, 'birthDate')
        if (name.length < 2) return reportError('Enter a student name of at least two characters.')
        if (birthDate && birthDate > day())
          return reportError('Date of birth cannot be in the future.')
        const pick = <T extends string>(field: string, list: readonly T[]) =>
          list.find((x) => x === value(form, field)) ?? ''
        const number = value(form, 'ownAdmissionNo')
        const own = number ? ownAdmissionNo.safeParse(number) : null
        if (own && !own.success)
          return reportError(
            'Use up to 20 letters, digits, / . or - in the admission number. Numbers like TC-0001 are given by the app.',
          )
        void save(
          {
            action: 'student',
            name,
            birthDate,
            details: {
              gender: pick('gender', genders),
              bloodGroup: pick('bloodGroup', bloodGroups),
              address: value(form, 'address'),
              category: pick('category', categories),
              medicalNotes: value(form, 'medicalNotes'),
            },
            parents: { mother: parentValue(mother), father: parentValue(father) },
            ...(numbered && { ownAdmissionNo: own?.data ?? null }),
            version: student.version,
          },
          'Student details saved',
        )
      }}
    >
      <h3 className="full">Edit student details</h3>
      <label className="full">
        Student name
        <input
          name="name"
          minLength={2}
          maxLength={80}
          required
          defaultValue={student.name}
          autoComplete="off"
          autoFocus
        />
      </label>
      <ParentName parent="mother" value={mother} change={setMother} />
      <ParentName parent="father" value={father} change={setFather} />
      <p className="full record-section-copy">
        Write them as they are on the birth certificate. Certificates print these names.
      </p>
      <DatePicker
        label="Date of birth"
        name="birthDate"
        birth
        defaultValue={student.birthDate}
        today={day()}
        disabled={busy}
      />
      <label>
        Gender
        <Select
          name="gender"
          label="Gender"
          options={optional(genders)}
          defaultValue={details.gender}
        />
      </label>
      <label>
        Blood group
        <Select
          name="bloodGroup"
          label="Blood group"
          options={optional(bloodGroups)}
          defaultValue={details.bloodGroup}
        />
      </label>
      <label>
        Category
        <Select
          name="category"
          label="Category"
          options={optional(categories)}
          defaultValue={details.category}
        />
      </label>
      {numbered && (
        <label className="full">
          Admission number
          <input
            name="ownAdmissionNo"
            maxLength={20}
            autoComplete="off"
            placeholder={student.ownAdmissionNo ? '' : student.admissionNo}
            defaultValue={student.ownAdmissionNo ?? ''}
          />
          <small>The school’s own number. Leave empty to use the app’s.</small>
        </label>
      )}
      <label className="full">
        Address
        <textarea name="address" rows={2} maxLength={300} defaultValue={details.address} />
      </label>
      <label className="full">
        Medical notes
        <textarea
          name="medicalNotes"
          rows={2}
          maxLength={500}
          defaultValue={details.medicalNotes}
        />
        <small>Allergies, conditions or medicines. Only the school office can see them.</small>
      </label>
    </RecordForm>
  )
}

export function ManageGuardian({
  guardian,
  busy,
  cancel,
  save,
  reportError,
}: Actions & { guardian?: GuardianRecord }) {
  const editing = !!guardian
  return (
    <RecordForm
      busy={busy}
      cancel={cancel}
      action={editing ? 'Save guardian' : 'Add guardian'}
      submit={(form) => {
        const name = value(form, 'name')
        const relationship = value(form, 'relationship')
        const phone = contactPhone.safeParse(value(form, 'phone'))
        const email = contactEmail.safeParse(value(form, 'email'))
        if (name.length < 2) return reportError('Enter a guardian name of at least two characters.')
        if (!phone.success) return reportError('Enter a valid 10-digit Indian mobile number.')
        if (!email.success) return reportError('Enter a valid email address.')
        if (editing) {
          void save(
            {
              action: 'guardian',
              guardianId: guardian.id,
              version: guardian.version,
              name,
              phone: phone.data,
              email: email.data,
            },
            'Guardian details saved',
          )
        } else {
          if (!relationship)
            return reportError('Enter the guardian’s relationship to this student.')
          void save(
            { action: 'create', name, phone: phone.data, email: email.data, relationship },
            'Guardian added',
          )
        }
      }}
    >
      <h3 className="full">{editing ? 'Edit guardian' : 'Add guardian'}</h3>
      {guardian && guardian.studentCount > 1 && (
        <p className="student-inline-warning full">
          This guardian is linked to {guardian.studentCount} students. Changes to their name, mobile
          number or email update the guardian record for every linked student.
        </p>
      )}
      {!editing && (
        <p className="student-dialog-copy full">
          Create a new guardian record and link it to this student. Verify the relationship after
          reviewing it.
        </p>
      )}
      <label className="full">
        Guardian name
        <input
          name="name"
          minLength={2}
          maxLength={80}
          required
          defaultValue={guardian?.name}
          placeholder="Full name"
          autoComplete="off"
          autoFocus
        />
      </label>
      <label>
        Mobile number
        <input
          name="phone"
          type="tel"
          defaultValue={guardian?.phone}
          maxLength={30}
          placeholder="10-digit mobile number"
          autoComplete="off"
        />
      </label>
      <label>
        Email address
        <input
          name="email"
          type="email"
          maxLength={200}
          defaultValue={guardian?.email}
          placeholder="guardian@example.org"
          autoComplete="off"
        />
      </label>
      {!editing && (
        <label className="full">
          Relationship
          <input
            name="relationship"
            maxLength={120}
            required
            placeholder="Mother, father, or guardian"
            autoComplete="off"
          />
        </label>
      )}
    </RecordForm>
  )
}

export function LinkGuardian({ busy, cancel, save, reportError }: Actions) {
  return (
    <RecordForm
      busy={busy}
      cancel={cancel}
      action="Link guardian"
      submit={(form) => {
        const guardianId = value(form, 'guardianId')
        const relationship = value(form, 'relationship')
        if (!guardianId) return reportError('Choose a guardian.')
        if (!relationship) return reportError('Enter the guardian’s relationship to this student.')
        void save({ action: 'link', guardianId, relationship }, 'Guardian linked')
      }}
    >
      <h3 className="full">Link existing guardian</h3>
      <p className="full student-dialog-copy">
        Use this when a brother or sister is already at the school. Both children then share one
        guardian record, so a new phone number is changed once.
      </p>
      <SearchSelect<GuardianOption>
        name="guardianId"
        path="erp/guardians"
        label="Guardian"
        find="Find by guardian, mobile number or child"
        empty="This school has no guardians yet."
        choice={(g) => ({
          value: g.id,
          label: [g.name, g.phone, g.students.join(', ')].filter(Boolean).join(' · '),
        })}
      />
      <label className="full">
        Relationship
        <input
          name="relationship"
          maxLength={120}
          required
          placeholder="Mother, father, or guardian"
          autoComplete="off"
        />
      </label>
    </RecordForm>
  )
}

export function EditRelationship({
  guardian,
  busy,
  cancel,
  save,
  reportError,
}: Actions & { guardian: GuardianRecord }) {
  return (
    <RecordForm
      busy={busy}
      cancel={cancel}
      action="Save relationship"
      submit={(form) => {
        const relationship = value(form, 'relationship')
        if (!relationship) return reportError('Enter the guardian’s relationship to this student.')
        void save(
          {
            action: 'relationship',
            guardianId: guardian.id,
            relationship,
            status: relationship === guardian.relationship ? guardian.status : 'Pending',
            linkVersion: guardian.linkVersion,
          },
          'Relationship updated',
        )
      }}
    >
      <h3 className="full">Edit relationship</h3>
      <p className="full student-dialog-copy">
        Update the guardian’s relationship to this student. Changing the relationship returns its
        verification to Pending.
      </p>
      <label className="full">
        Relationship
        <input
          name="relationship"
          maxLength={120}
          required
          defaultValue={guardian.relationship}
          autoComplete="off"
          autoFocus
        />
      </label>
    </RecordForm>
  )
}

export function LinkPortal({
  token,
  student,
  guardian,
  busy,
  cancel,
  save,
  reportError,
}: Actions & { token: string; student: StudentRecord; guardian?: GuardianRecord }) {
  const role = guardian ? 'Parent' : 'Student'
  return (
    <RecordForm
      busy={busy}
      cancel={cancel}
      action="Link sign-in"
      submit={(form) => {
        const login = value(form, 'login')
        if (!login) return reportError('Choose a sign-in.')
        void save(
          { action: 'portal', guardianId: guardian?.id ?? null, login, current: null },
          'Sign-in linked',
        )
      }}
    >
      <h3 className="full">Link a portal sign-in to {guardian?.name ?? student.name}</h3>
      <p className="full student-dialog-copy">
        {guardian
          ? 'This sign-in will show every student whose link to this guardian is verified.'
          : 'This sign-in will show only this student’s own record.'}
      </p>
      <SearchSelect<PortalLogin>
        path={'erp/portal-logins?role=' + role}
        name="login"
        label="Sign-in"
        find="Find a sign-in"
        empty={`No free sign-ins. A school administrator can create one with the ${role} role in Team access.`}
        choice={(x) => ({ value: x.login, label: `${x.name} (${x.login})` })}
      />
    </RecordForm>
  )
}
