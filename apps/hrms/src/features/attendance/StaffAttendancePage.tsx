'use client'
import { Person } from '@campus/workspace/features/photos/Photos'
import { useState } from 'react'
import { staffStatuses, type StaffRegister, type StaffRegisterCommand } from '@campus/contracts'
import { Button, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { day as currentDay } from '@campus/workspace/lib/format'
import './attendance.css'

export function StaffAttendancePage() {
  const [day, setDay] = useState(currentDay())
  const { setNotice, toast } = useNotice()
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Staff attendance</h1>
          <p>Mark everyone once a day. Payroll uses absences and half days.</p>
        </div>
      </header>
      <section className="panel" aria-label="Staff register">
        <div className="toolbar">
          <div className="grid staff-day">
            <DatePicker
              label="Date"
              name="day"
              required
              today={currentDay()}
              defaultValue={day}
              onChange={setDay}
            />
          </div>
        </div>
        <Register key={day} day={day} saved={() => setNotice('Staff attendance saved')} />
      </section>
      {toast}
    </div>
  )
}

function Register({ day, saved }: { day: string; saved: () => void }) {
  const { token } = useWorkspace()
  const { data, error, reload } = useReport<StaffRegister>('hrms/attendance?day=' + day)
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="staff register" />
    )
  if (!data.staff.length) return <p className="finance-empty">Nobody was working on this date.</p>
  // Approved full-day leave is filled in until someone saves a different mark.
  const statusOf = (s: StaffRegister['staff'][number]) =>
    edits[s.employeeId] ?? s.status ?? (s.fullLeave ? 'Leave' : '')
  const left = data.staff.filter((s) => !statusOf(s)).length
  const changed = data.staff.some((s) => statusOf(s) !== (s.status ?? ''))

  async function save() {
    if (!data) return
    setSaving(true)
    setProblem('')
    try {
      const marks = data.staff.map((s) => ({ employeeId: s.employeeId, status: statusOf(s) }))
      const body = { version: data.version, marks } as StaffRegisterCommand
      await request('hrms/attendance/' + day, token, body)
      await reload()
      setEdits({})
      saved()
    } catch (err) {
      setProblem((err as Error).message)
    }
    setSaving(false)
  }
  return (
    <>
      {data.closed && <p className="staff-note">{data.closed}</p>}
      <div className="table-wrap finance-table">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Approved leave</th>
              <th>Attendance</th>
            </tr>
          </thead>
          <tbody>
            {data.staff.map((s) => (
              <tr key={s.employeeId}>
                <td>
                  <Person name={s.name} who={'employee:' + s.employeeId}>
                    <strong>{s.name}</strong>
                    <small>{s.code}</small>
                  </Person>
                </td>
                <td data-label="Approved leave">{s.leave ?? '–'}</td>
                <td data-label="Attendance" className="staff-mark">
                  <Select
                    key={s.employeeId + data.version}
                    label={'Attendance for ' + s.name}
                    placeholder="Not marked"
                    value={statusOf(s)}
                    disabled={!!data.closed || saving}
                    options={staffStatuses.filter(
                      (status) => status !== 'Leave' || s.fullLeave || s.status === 'Leave',
                    )}
                    onChange={(status) => setEdits({ ...edits, [s.employeeId]: status })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(problem || error) && (
        <div role="alert">
          {problem || error} <button onClick={() => void reload()}>Refresh register</button>
        </div>
      )}
      {!data.closed && (
        <div className="staff-footer">
          <span role="status">{left ? `${left} still to mark` : 'Everyone is marked'}</span>
          <div className="finance-actions">
            {!!left && (
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() =>
                  setEdits({
                    ...edits,
                    ...Object.fromEntries(
                      data.staff.filter((s) => !statusOf(s)).map((s) => [s.employeeId, 'Present']),
                    ),
                  })
                }
              >
                Mark the rest present
              </Button>
            )}
            <Button disabled={saving || !!left || !changed} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save attendance'}
            </Button>
          </div>
        </div>
      )}
    </>
  )
}
