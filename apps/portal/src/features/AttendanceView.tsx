import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { FamilyChild, FamilyLeave, FamilyLeaveCommand, FamilyRecord } from '@campus/contracts'
import { Button, DatePicker } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog, useNotice } from '@campus/workspace/features/forms/shared'
import { pretty } from '@campus/workspace/lib/format'
import { Rows } from '@campus/workspace/features/forms/Rows'

export function AttendanceView({
  record,
  child,
  today,
  reload,
}: {
  record: FamilyRecord
  child: FamilyChild
  today: string
  reload: () => Promise<void>
}) {
  const { token } = useWorkspace()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  const path = `portal/students/${child.id}/leave`
  // Students can read their record. Only a guardian asks for leave.
  const canAsk = child.relationship !== null && child.active && child.section !== null
  const marked = record.attendance.length

  async function cancel(leave: FamilyLeave) {
    setBusy(true)
    setProblem('')
    try {
      await request(`${path}/${leave.id}/cancel`, token, { version: leave.version })
      setNotice('Request cancelled')
    } catch (err) {
      setProblem((err as Error).message)
    }
    await reload()
    setBusy(false)
  }
  return (
    <>
      <section className="panel" aria-label="Leave">
        <div className="finance-heading">
          <h2>Leave</h2>
          {canAsk && (
            <Button onClick={() => setAsking(true)}>
              <Plus size={17} /> Request leave
            </Button>
          )}
        </div>
        {problem && <div role="alert">{problem}</div>}
        <Rows
          empty="No leave requested this year."
          columns={['Dates', 'Reason', 'Status', '']}
          rows={record.leave.map((leave) => ({
            key: leave.id,
            cells: [
              leave.from === leave.to
                ? pretty(leave.from, true)
                : `${pretty(leave.from)} to ${pretty(leave.to, true)}`,
              leave.reason,
              leave.status,
              leave.mine && canAsk && leave.status === 'Pending' && (
                <button
                  className="text-action"
                  disabled={busy}
                  aria-label={'Cancel leave from ' + pretty(leave.from, true)}
                  onClick={() => void cancel(leave)}
                >
                  Cancel request
                </button>
              ),
            ],
          }))}
        />
      </section>
      <section className="panel" aria-label="Attendance">
        <div className="finance-heading">
          <div>
            <h2>Attendance</h2>
            {record.percent !== null && (
              <p>
                {record.percent}% of {marked} marked {marked === 1 ? 'day' : 'days'}
              </p>
            )}
          </div>
        </div>
        <Rows
          empty="No attendance marked yet."
          columns={['Date', 'Attendance']}
          rows={record.attendance.map((x) => ({
            key: x.day,
            cells: [pretty(x.day, true), x.status],
          }))}
        />
      </section>
      {asking && (
        <ActionDialog
          title={'Request leave for ' + child.name}
          action="Send request"
          close={() => setAsking(false)}
          submit={async (form, id) => {
            await request(path, token, {
              id,
              from: String(form.get('from')),
              to: String(form.get('to')),
              reason: String(form.get('reason')),
            } satisfies FamilyLeaveCommand)
            setAsking(false)
            setNotice('Leave requested')
            await reload()
          }}
        >
          <DatePicker label="First day" name="from" required today={today} defaultValue={today} />
          <DatePicker label="Last day" name="to" required today={today} defaultValue={today} />
          <label className="full">
            Reason
            <input name="reason" required minLength={3} maxLength={200} />
          </label>
        </ActionDialog>
      )}
      {toast}
    </>
  )
}
