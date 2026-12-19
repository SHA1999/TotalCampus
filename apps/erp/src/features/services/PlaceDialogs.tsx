'use client'
import { useState } from 'react'
import type {
  EndPlaceCommand,
  PlaceCommand,
  ServiceBillCommand,
  ServiceGroup,
  ServiceKind,
  ServicePlace,
  Services,
} from '@campus/contracts'
import { DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { exactMoney } from '@campus/workspace/lib/format'
import { groupName, words } from './words'

const transportFees = '4020'

export function PlaceDialog({
  kind,
  groups,
  students,
  today,
  close,
  done,
}: {
  kind: ServiceKind
  // Only those with a free place.
  groups: ServiceGroup[]
  students: Services['students']
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [groupId, setGroupId] = useState(groups.length === 1 ? groups[0].id : '')
  const group = groups.find((g) => g.id === groupId)
  const word = words[kind]
  return (
    <ActionDialog
      title="Add student"
      action="Add student"
      close={close}
      disabled={!groups.length || !students.length}
      submit={async (form, id) => {
        const body = {
          id,
          studentId: String(form.get('student')),
          stop: String(form.get('stop') ?? ''),
          starts: String(form.get('starts')),
        } satisfies PlaceCommand
        await request(`erp/services/${groupId}/places`, token, body)
        done()
      }}
    >
      {(!groups.length || !students.length) && (
        <p className="full finance-copy">
          {groups.length
            ? 'Every enrolled student already has a place.'
            : `Every ${word.group} is full. Add another one first.`}
        </p>
      )}
      <label className="full">
        Student
        <Select
          name="student"
          label="Student"
          required
          placeholder="Choose a student"
          options={students.map((s) => ({
            value: s.id,
            label: `${s.name}, Class ${s.grade} (${s.admissionNo})`,
          }))}
        />
      </label>
      <label className={kind === 'Hostel' ? undefined : 'full'}>
        {kind === 'Transport' ? 'Route' : 'Room'}
        <Select
          name="group"
          label={kind === 'Transport' ? 'Route' : 'Room'}
          required
          placeholder="Choose one"
          value={groupId}
          options={groups.map((g) => ({
            value: g.id,
            label: `${groupName(kind, g)} (${g.capacity - g.used} free)`,
          }))}
          onChange={setGroupId}
        />
      </label>
      {kind === 'Transport' && (
        <label>
          Stop
          <Select
            key={groupId}
            name="stop"
            label="Stop"
            required
            placeholder={group ? 'Choose a stop' : 'Choose a route first'}
            options={(group?.stops ?? []).map((s) => ({
              value: s.name,
              label: `${s.name}, ${s.pickup}`,
            }))}
          />
        </label>
      )}
      <DatePicker label="From" name="starts" required today={today} defaultValue={today} />
    </ActionDialog>
  )
}

export function EndDialog({
  place,
  today,
  close,
  done,
}: {
  place: ServicePlace
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title="End place"
      action="End place"
      destructive
      close={close}
      submit={async (form) => {
        const body = {
          ends: String(form.get('ends')),
          version: place.version,
        } satisfies EndPlaceCommand
        await request(`erp/places/${place.id}/end`, token, body)
        done()
      }}
    >
      <p className="full finance-copy">
        {place.student}’s place becomes free. Bills already issued do not change.
      </p>
      <DatePicker label="Last day" name="ends" required today={today} defaultValue={today} />
    </ActionDialog>
  )
}

export function BillDialog({
  kind,
  data,
  close,
  done,
}: {
  kind: ServiceKind
  data: Services
  close: () => void
  done: (students: number) => void
}) {
  const { token } = useWorkspace()
  const charged = data.groups.filter((group) => group.fee)
  const students = charged.reduce((sum, group) => sum + group.used, 0)
  const total = charged.reduce((sum, group) => sum + group.used * group.fee, 0)
  return (
    <ActionDialog
      title="Issue bills"
      action="Issue bills"
      close={close}
      submit={async (form, requestId) => {
        const body = {
          requestId,
          label: String(form.get('label')),
          posted: String(form.get('posted')),
          due: String(form.get('due')),
          account: String(form.get('account')),
        } satisfies ServiceBillCommand
        const result = await request<{ students: number }>(`erp/services/${kind}/bill`, token, body)
        done(result.students)
      }}
    >
      <p className="full finance-copy">
        {students} {students === 1 ? 'student has' : 'students have'} a place with a fee,{' '}
        {exactMoney(total)} in total. Anyone already billed under the same name is left out. The
        bills appear in Fee billing.
      </p>
      <label>
        Name on the bill
        <input
          name="label"
          required
          maxLength={60}
          placeholder={kind === 'Transport' ? 'Bus, April' : 'Hostel, term 1'}
        />
      </label>
      <label>
        Income account
        <Select
          name="account"
          label="Income account"
          required
          placeholder="Choose an account"
          defaultValue={
            kind === 'Transport' && data.accounts.some((a) => a.code === transportFees)
              ? transportFees
              : undefined
          }
          options={data.accounts.map((a) => ({ value: a.code, label: a.name }))}
        />
      </label>
      <DatePicker
        label="Bill date"
        name="posted"
        required
        today={data.today}
        defaultValue={data.today}
      />
      <DatePicker
        label="Due date"
        name="due"
        required
        today={data.today}
        defaultValue={data.today}
      />
    </ActionDialog>
  )
}
