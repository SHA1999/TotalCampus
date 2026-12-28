'use client'
import { useState } from 'react'
import {
  bloodGroups,
  genders,
  maritalStatuses,
  type StaffDetailsCommand,
  type StaffProfile,
} from '@campus/contracts'
import { Checkbox, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'

const choices = (values: readonly string[]) => [
  { value: '', label: 'Not set' },
  ...values.map((value) => ({ value, label: value })),
]

export function DetailsDialog({
  id,
  data,
  close,
  done,
}: {
  id: string
  data: StaffProfile
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const old = data.details
  const [same, setSame] = useState(
    !!old?.currentAddress && old.currentAddress === old.permanentAddress,
  )
  return (
    <ActionDialog
      title={'Personal details of ' + data.employee.name}
      action="Save personal details"
      size="wide"
      close={close}
      submit={async (form) => {
        const text = (name: string) => String(form.get(name) ?? '').trim()
        const contacts = [1, 2].flatMap((n) => {
          const contact = {
            name: text('contactName' + n),
            relationship: text('contactRelationship' + n),
            phone: text('contactPhone' + n),
          }
          const filled = Object.values(contact).filter(Boolean).length
          if (filled && filled < 3)
            throw new Error(`Fill in all three boxes of emergency contact ${n}, or none.`)
          return filled ? [contact] : []
        })
        const body = {
          born: text('born') || null,
          gender: text('gender') as StaffDetailsCommand['gender'],
          bloodGroup: text('bloodGroup') as StaffDetailsCommand['bloodGroup'],
          maritalStatus: text('maritalStatus') as StaffDetailsCommand['maritalStatus'],
          phone: text('phone'),
          email: text('email'),
          currentAddress: text('currentAddress'),
          permanentAddress: text(same ? 'currentAddress' : 'permanentAddress'),
          contacts,
          version: old?.version ?? 0,
        } satisfies StaffDetailsCommand
        await request(`hrms/staff/${id}/details`, token, body)
        done()
      }}
    >
      <DatePicker
        label="Date of birth"
        name="born"
        birth
        today={data.today}
        defaultValue={old?.born}
      />
      <label>
        Gender
        <Select
          name="gender"
          label="Gender"
          defaultValue={old?.gender ?? ''}
          options={choices(genders)}
        />
      </label>
      <label>
        Blood group
        <Select
          name="bloodGroup"
          label="Blood group"
          defaultValue={old?.bloodGroup ?? ''}
          options={choices(bloodGroups)}
        />
      </label>
      <label>
        Marital status
        <Select
          name="maritalStatus"
          label="Marital status"
          defaultValue={old?.maritalStatus ?? ''}
          options={choices(maritalStatuses)}
        />
      </label>
      <label>
        Personal phone
        <input name="phone" type="tel" maxLength={20} defaultValue={old?.phone} />
      </label>
      <label>
        Personal email
        <input name="email" type="email" maxLength={254} defaultValue={old?.email} />
      </label>
      <label className="full">
        Current address
        <textarea
          name="currentAddress"
          rows={2}
          maxLength={300}
          defaultValue={old?.currentAddress}
        />
      </label>
      <label className="check full">
        <Checkbox checked={same} onCheckedChange={(value) => setSame(value === true)} />
        The permanent address is the same
      </label>
      {!same && (
        <label className="full">
          Permanent address
          <textarea
            name="permanentAddress"
            rows={2}
            maxLength={300}
            defaultValue={old?.permanentAddress}
          />
        </label>
      )}
      {[1, 2].map((n) => {
        const contact = old?.contacts[n - 1]
        return (
          <div
            className="full staff-contact"
            role="group"
            aria-label={'Emergency contact ' + n}
            key={n}
          >
            <strong>{n === 1 ? 'Emergency contact' : 'Second emergency contact (optional)'}</strong>
            <div className="grid">
              <label>
                Name
                <input
                  name={'contactName' + n}
                  minLength={2}
                  maxLength={80}
                  defaultValue={contact?.name}
                />
              </label>
              <label>
                Relationship
                <input
                  name={'contactRelationship' + n}
                  minLength={2}
                  maxLength={40}
                  placeholder="Brother"
                  defaultValue={contact?.relationship}
                />
              </label>
              <label>
                Phone
                <input
                  name={'contactPhone' + n}
                  type="tel"
                  maxLength={20}
                  defaultValue={contact?.phone}
                />
              </label>
            </div>
          </div>
        )
      })}
    </ActionDialog>
  )
}
