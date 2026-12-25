'use client'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import {
  classTitle,
  type LeaveCommand,
  type LeaveList,
  type LeaveRequest,
  type StudentOption,
} from '@campus/contracts'
import { Button, DatePicker, Pagination, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { pretty } from '@campus/workspace/lib/format'
import { SearchSelect } from '@campus/workspace/features/forms/SearchSelect'
import { ActionDialog, useReport } from '@campus/workspace/features/forms/shared'

export function LeaveView({ notify }: { notify: (message: string) => void }) {
  const { token } = useWorkspace()
  const [page, setPage] = useState(0)
  const { data, error, reload } = useReport<LeaveList>('erp/leave?page=' + page)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<string>()
  const [problem, setProblem] = useState('')

  async function decide(leave: LeaveRequest, status: 'Approved' | 'Rejected' | 'Cancelled') {
    setBusy(leave.id + status)
    setProblem('')
    try {
      await request('erp/leave/' + leave.id, token, { status, version: leave.version })
      notify('Leave ' + status.toLowerCase())
    } catch (err) {
      setProblem((err as Error).message)
    }
    await reload()
    setBusy(undefined)
  }
  if (!data) return error ? <div role="alert">{error}</div> : <LoadingPanel label="leave" />
  return (
    <>
      <div className="finance-heading">
        <div>
          <h2>Student leave</h2>
          <p>
            Approved leave fills in the register for those days. It does not change saved registers.
          </p>
        </div>
        {data.canAdd && (
          <Button variant="secondary" onClick={() => setAdding(true)}>
            <Plus size={16} /> Record leave
          </Button>
        )}
      </div>
      {(problem || error) && <div role="alert">{problem || error}</div>}
      {data.requests.length ? (
        <div className="table-wrap finance-table">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Dates</th>
                <th>Reason</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {data.requests.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.student}</strong>
                    <small>
                      {classTitle(row.grade)}
                      {row.section && ' · ' + row.section}
                    </small>
                  </td>
                  <td data-label="Dates">
                    {row.from === row.to
                      ? pretty(row.from, true)
                      : `${pretty(row.from)} to ${pretty(row.to, true)}`}
                  </td>
                  <td className="wrap" data-label="Reason">
                    {row.reason}
                  </td>
                  <td data-label="Status">{row.status}</td>
                  <td>
                    {row.status === 'Pending' && (
                      <>
                        <button
                          className="text-action"
                          disabled={!!busy}
                          aria-label={'Approve leave for ' + row.student}
                          onClick={() => void decide(row, 'Approved')}
                        >
                          {busy === row.id + 'Approved' ? <Working>Approving…</Working> : 'Approve'}
                        </button>
                        <button
                          className="text-action"
                          disabled={!!busy}
                          aria-label={'Reject leave for ' + row.student}
                          onClick={() => void decide(row, 'Rejected')}
                        >
                          {busy === row.id + 'Rejected' ? <Working>Rejecting…</Working> : 'Reject'}
                        </button>
                      </>
                    )}
                    {row.status === 'Approved' && (
                      <button
                        className="text-action"
                        disabled={!!busy}
                        aria-label={'Cancel leave for ' + row.student}
                        onClick={() => void decide(row, 'Cancelled')}
                      >
                        {busy === row.id + 'Cancelled' ? (
                          <Working>Cancelling…</Working>
                        ) : (
                          'Cancel leave'
                        )}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.total > 50 && (
            <Pagination
              start={page * 50}
              count={50}
              page={page}
              last={Math.ceil(data.total / 50) - 1}
              total={data.total}
              setPage={setPage}
            />
          )}
        </div>
      ) : (
        <p className="finance-empty">
          {data.canAdd
            ? 'No leave recorded yet.'
            : 'No placed students to record leave for. Class teachers see their own section.'}
        </p>
      )}
      {adding && (
        <ActionDialog
          title="Record leave"
          action="Save leave"
          close={() => setAdding(false)}
          submit={async (form, id) => {
            const body = {
              id,
              enrolmentId: String(form.get('student')),
              from: String(form.get('from')),
              to: String(form.get('to')),
              reason: String(form.get('reason')),
            } satisfies LeaveCommand
            await request('erp/leave', token, body)
            setAdding(false)
            notify('Leave recorded')
            await reload()
          }}
        >
          <SearchSelect<StudentOption>
            path="erp/leave/students"
            name="student"
            label="Student"
            find="Find a student"
            empty="No placed students."
            choice={(s) => ({
              value: s.id,
              label: `${s.name} · ${classTitle(s.grade)} ${s.section}`,
            })}
          />
          <DatePicker
            label="First day"
            name="from"
            required
            today={data.today}
            defaultValue={data.today}
          />
          <DatePicker
            label="Last day"
            name="to"
            required
            today={data.today}
            defaultValue={data.today}
          />
          <label className="full">
            Reason
            <input name="reason" required minLength={3} maxLength={200} />
          </label>
        </ActionDialog>
      )}
    </>
  )
}
