'use client'
import { Person } from '@campus/workspace/features/photos/Photos'
import { useState } from 'react'
import type { LeaveType, StaffLeave, StaffLeaveCommand } from '@campus/contracts'
import { Checkbox, DatePicker, Select, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { pretty } from '@campus/workspace/lib/format'

export const dayCount = (days: number) => `${days} ${days === 1 ? 'day' : 'days'}`

export function LeaveRequests({
  requests,
  showNames,
  changed,
}: {
  requests: StaffLeave[]
  showNames?: boolean
  changed: (message: string) => Promise<void>
}) {
  const { data, token } = useWorkspace()
  const { hrLeave, schoolAdmin } = data.permissions
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')

  async function decide(leave: StaffLeave, status: 'Approved' | 'Rejected' | 'Cancelled') {
    setBusy(leave.id + status)
    setProblem('')
    try {
      await request('hrms/leave/' + leave.id, token, { status, version: leave.version })
      await changed('Leave ' + status.toLowerCase())
    } catch (err) {
      setProblem((err as Error).message)
    }
    setBusy('')
  }
  const action = (
    leave: StaffLeave,
    label: string,
    status: 'Approved' | 'Rejected' | 'Cancelled',
  ) => (
    <button
      className="text-action"
      disabled={!!busy}
      aria-label={`${label} for ${leave.employee}, ${pretty(leave.from, true)}`}
      onClick={() => void decide(leave, status)}
    >
      {busy === leave.id + status ? <Working>Saving…</Working> : label}
    </button>
  )
  if (!requests.length) return <p className="finance-empty">No leave requested yet.</p>
  return (
    <>
      {problem && <div role="alert">{problem}</div>}
      <div className="table-wrap finance-table">
        <table>
          <thead>
            <tr>
              {showNames && <th>Name</th>}
              <th>Leave</th>
              <th>Dates</th>
              <th>Reason</th>
              <th>Status</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {requests.map((row) => {
              const canDecide = hrLeave && (!row.mine || schoolAdmin)
              return (
                <tr key={row.id}>
                  {showNames && (
                    <td>
                      <Person name={row.employee} who={'employee:' + row.employeeId}>
                        <strong>{row.employee}</strong>
                      </Person>
                    </td>
                  )}
                  <td data-label="Leave">{row.type}</td>
                  <td data-label="Dates">
                    {row.from === row.to
                      ? pretty(row.from, true)
                      : `${pretty(row.from)} to ${pretty(row.to, true)}`}
                    <small>{dayCount(row.days)}</small>
                  </td>
                  <td className="wrap" data-label="Reason">
                    {row.reason}
                  </td>
                  <td data-label="Status">{row.status}</td>
                  <td>
                    {row.status === 'Pending' && canDecide && (
                      <>
                        {action(row, 'Approve', 'Approved')}
                        {action(row, 'Reject', 'Rejected')}
                      </>
                    )}
                    {((row.status === 'Pending' && row.mine && !canDecide) ||
                      (row.status === 'Approved' && canDecide)) &&
                      action(row, 'Cancel leave', 'Cancelled')}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function LeaveDialog({
  staff,
  types,
  used,
  today,
  close,
  done,
}: {
  // One person when somebody asks for their own leave.
  staff: { id: string; name: string }[]
  types: LeaveType[]
  used: { employeeId?: string; typeId: string; days: number }[]
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const active = types.filter((t) => t.active)
  const only = staff.length === 1 ? staff[0].id : ''
  const [employeeId, setEmployee] = useState(only)
  const [typeId, setType] = useState(active[0]?.id ?? '')
  const [half, setHalf] = useState(false)
  const type = active.find((t) => t.id === typeId)
  const taken = used.find(
    (u) => u.typeId === typeId && (!u.employeeId || u.employeeId === employeeId),
  )
  return (
    <ActionDialog
      title="Request leave"
      action="Save request"
      close={close}
      disabled={!active.length}
      submit={async (form, id) => {
        const from = String(form.get('from'))
        const body = {
          id,
          employeeId,
          typeId,
          from,
          to: half ? from : String(form.get('to')),
          half,
          reason: String(form.get('reason')),
        } satisfies StaffLeaveCommand
        await request('hrms/leave', token, body)
        done()
      }}
    >
      {!only && (
        <label className="full">
          Staff member
          <Select
            name="employee"
            label="Staff member"
            required
            placeholder="Choose a person"
            value={employeeId}
            onChange={setEmployee}
            options={staff.map((s) => ({ value: s.id, label: s.name }))}
          />
        </label>
      )}
      <label className="full">
        Type of leave
        <Select
          label="Type of leave"
          value={typeId}
          onChange={setType}
          options={active.map((t) => ({ value: t.id, label: t.name }))}
        />
        {type && employeeId && (
          <small>
            {type.days === null
              ? 'No yearly limit.'
              : `${Math.max(0, type.days - (taken?.days ?? 0))} of ${type.days} days left this year.`}
            {!type.paid && ' Pay is reduced for these days.'}
          </small>
        )}
      </label>
      <label className="full check">
        <Checkbox checked={half} onCheckedChange={(value) => setHalf(value === true)} />
        Half day
      </label>
      <DatePicker
        label={half ? 'Date' : 'First day'}
        name="from"
        required
        today={today}
        defaultValue={today}
      />
      {!half && (
        <DatePicker label="Last day" name="to" required today={today} defaultValue={today} />
      )}
      <label className="full">
        Reason
        <input name="reason" required minLength={3} maxLength={200} />
      </label>
    </ActionDialog>
  )
}
