'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { weekdays, type SchoolDay } from '@campus/contracts'
import { Button, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { pretty } from '@campus/workspace/lib/format'

const loading = () => <LoadingOverlay />
const WeekDialog = dynamic(() => import('./SetupDialogs').then((m) => m.WeekDialog), { loading })
const HolidayDialog = dynamic(() => import('./SetupDialogs').then((m) => m.HolidayDialog), {
  loading,
})

export function SchoolDayView({
  setup,
  canManage,
  done,
}: {
  setup: SchoolDay
  canManage: boolean
  done: (message: string) => unknown
}) {
  const { token } = useWorkspace()
  const { working, run } = useWork()
  const [open, setOpen] = useState<'week' | 'holiday'>()
  const [error, setError] = useState('')
  const finish = (message: string) => {
    setOpen(undefined)
    done(message)
  }
  async function remove(day: string) {
    await run(day, async () => {
      setError('')
      try {
        await request('erp/holidays', token, { action: 'remove', day })
        await done('Holiday removed')
      } catch (err) {
        setError((err as Error).message)
      }
    })
  }
  return (
    <>
      <div className="finance-heading">
        <div>
          <h2>Working days and periods</h2>
          <p>{setup.days.map((day) => weekdays[day - 1]).join(', ')}</p>
        </div>
        {canManage && (
          <Button variant="secondary" onClick={() => setOpen('week')}>
            Edit school day
          </Button>
        )}
      </div>
      <dl className="timetable-times">
        {setup.periods.map((p) => (
          <div key={p.number}>
            <dt>Period {p.number}</dt>
            <dd>
              {p.starts}–{p.ends}
            </dd>
          </div>
        ))}
      </dl>
      <div className="finance-heading">
        <div>
          <h2>Holidays</h2>
          <p>Attendance cannot be taken on these dates.</p>
        </div>
        {canManage && (
          <Button variant="secondary" onClick={() => setOpen('holiday')}>
            <Plus size={16} /> Add holiday
          </Button>
        )}
      </div>
      {error && <div role="alert">{error}</div>}
      {setup.holidays.length ? (
        <div className="table-wrap finance-table">
          <table>
            <thead>
              <tr>
                <th>Holiday</th>
                <th>Date</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {setup.holidays.map((row) => (
                <tr key={row.day}>
                  <td>
                    <strong>{row.name}</strong>
                  </td>
                  <td data-label="Date">{pretty(row.day, true)}</td>
                  <td>
                    {canManage && (
                      <button
                        className="text-action"
                        aria-label={'Remove ' + row.name}
                        disabled={!!working}
                        onClick={() => void remove(row.day)}
                      >
                        {working === row.day ? <Working>Removing…</Working> : 'Remove'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="finance-empty">No holidays added yet.</p>
      )}
      {open === 'week' && (
        <WeekDialog
          setup={setup}
          close={() => setOpen(undefined)}
          done={() => finish('School day saved')}
        />
      )}
      {open === 'holiday' && (
        <HolidayDialog
          today={setup.today}
          close={() => setOpen(undefined)}
          done={() => finish('Holiday added')}
        />
      )}
    </>
  )
}
