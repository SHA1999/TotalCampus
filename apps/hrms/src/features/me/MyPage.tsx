'use client'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { MyStaffRecord, Payslip } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { dayCount, LeaveDialog, LeaveRequests } from '../leave/LeaveRequests'
import { monthLabel, PrintPayslips } from '../payroll/PrintPayslips'
import { PayFacts } from '../staff/PayFacts'
import { BackgroundFacts } from '../staff/BackgroundPanel'
import { DocumentList } from '../staff/DocumentsPanel'
import { MoveList } from '../staff/MovesPanel'
import { PersonalFacts, WorkFacts } from '../staff/ProfileFacts'

export function MyPage() {
  const { data, error, reload } = useReport<MyStaffRecord>('hrms/me')
  const [view, setView] = useState('Leave')
  const [asking, setAsking] = useState(false)
  const [printing, setPrinting] = useState<Payslip>()
  const { setNotice, toast } = useNotice()
  const changed = async (message: string) => {
    setNotice(message)
    await reload()
  }
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="your record" />
    )
  const { employee } = data
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>My HR</h1>
          <p>
            {employee
              ? `${employee.name} · ${employee.designation} · ${employee.code}`
              : 'Your own leave, attendance and payslips.'}
          </p>
        </div>
        {employee && (
          <Button onClick={() => setAsking(true)}>
            <Plus size={17} /> Request leave
          </Button>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      {!employee && (
        <section className="panel">
          <p className="finance-empty">
            Your sign-in is not linked to a staff record yet. Ask an HR manager to link it.
          </p>
        </section>
      )}
      {employee && (
        <section className="panel" aria-label={view}>
          <div className="toolbar">
            <Tabs
              values={['Leave', 'Attendance', 'Payslips', 'My details']}
              value={view}
              select={setView}
            />
          </div>
          {view === 'Leave' && (
            <>
              <div className="finance-heading">
                <p>
                  {data.types
                    .filter((t) => t.active && t.days !== null)
                    .map((t) => {
                      const used = data.used.find((u) => u.typeId === t.id)?.days ?? 0
                      return `${t.name}: ${dayCount(Math.max(0, (t.days ?? 0) - used))} left`
                    })
                    .join(' · ')}
                </p>
              </div>
              <LeaveRequests requests={data.requests} changed={changed} />
            </>
          )}
          {view === 'My details' && (
            <>
              <div className="finance-heading">
                <p>Ask HR to correct anything that is wrong or missing.</p>
              </div>
              <div className="staff-profile">
                <WorkFacts person={employee} manager={data.manager} />
                <PersonalFacts details={data.details} />
                <PayFacts pay={data.pay} />
                {data.records && <BackgroundFacts records={data.records} />}
              </div>
              {!!data.records?.documents?.length && (
                <section aria-labelledby="my-documents">
                  <h2 className="staff-my-heading" id="my-documents">
                    Documents
                  </h2>
                  <DocumentList
                    person={employee.id}
                    today={data.today}
                    documents={data.records.documents}
                  />
                </section>
              )}
              {!!data.records?.moves.length && (
                <section aria-labelledby="my-moves">
                  <h2 className="staff-my-heading" id="my-moves">
                    Promotions and transfers
                  </h2>
                  <MoveList moves={data.records.moves} />
                </section>
              )}
            </>
          )}
          {view === 'Attendance' &&
            (data.attendance.length ? (
              <div className="table-wrap finance-table">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Attendance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.attendance.map((row) => (
                      <tr key={row.day}>
                        <td>
                          <strong>{pretty(row.day, true)}</strong>
                        </td>
                        <td data-label="Attendance">{row.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="finance-empty">No attendance marked yet.</p>
            ))}
          {view === 'Payslips' &&
            (data.payslips.length ? (
              <div className="table-wrap finance-table">
                <table>
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Days paid</th>
                      <th className="amount">Net pay</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.payslips.map((slip) => (
                      <tr key={slip.month}>
                        <td>
                          <strong>{monthLabel(slip.month)}</strong>
                        </td>
                        <td data-label="Days paid">
                          {slip.payDays} of {slip.monthDays}
                        </td>
                        <td className="amount" data-label="Net pay">
                          {exactMoney(slip.net)}
                        </td>
                        <td>
                          <button
                            className="text-action"
                            aria-label={'Print payslip for ' + monthLabel(slip.month)}
                            onClick={() => setPrinting(slip)}
                          >
                            Print
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="finance-empty">No payslips yet.</p>
            ))}
        </section>
      )}
      {asking && employee && (
        <LeaveDialog
          staff={[employee]}
          types={data.types}
          used={data.used}
          today={data.today}
          close={() => setAsking(false)}
          done={() => {
            setAsking(false)
            void changed('Leave requested')
          }}
        />
      )}
      {printing && <PrintPayslips slips={[printing]} done={() => setPrinting(undefined)} />}
      {toast}
    </div>
  )
}
