'use client'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'
import { Download } from 'lucide-react'
import { staffReports, type StaffReport, type StaffReportName } from '@campus/contracts'
import { Button, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { allBranches, BranchFilter } from '@campus/workspace/features/branches/Branches'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { paths } from '@campus/workspace/layouts/navigation'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { saveCsv } from '@campus/workspace/lib/csv'
import { academicLabel, day } from '@campus/workspace/lib/format'
import { monthLabel } from '../payroll/PrintPayslips'
import { monthsBefore } from '../payroll/months'
import { plainCell } from './cells'
import { ReportTable } from './ReportTable'
import '../staff/profile.css'
import './reports.css'

const names = Object.keys(staffReports) as StaffReportName[]

export function StaffReportsPage() {
  return (
    <Suspense fallback={<LoadingPanel label="reports" />}>
      <Reports />
    </Suspense>
  )
}

function Reports() {
  const { token, data: school } = useWorkspace()
  const { hrManage, schoolAdmin } = school.permissions
  const router = useRouter()
  const wanted = useSearchParams().get('report')
  const open = names.filter((name) => hrManage || !staffReports[name].managers)
  const name = open.find((x) => x === wanted) ?? 'strength'
  const { title, period } = staffReports[name]
  const today = day()
  const thisYear = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
  const [month, setMonth] = useState(today.slice(0, 7))
  const [year, setYear] = useState(String(thisYear))
  const [branch, setBranch] = useState(allBranches)
  const query = {
    report: name,
    ...(period === 'month' ? { month } : {}),
    ...(period === 'year' ? { year } : {}),
    ...(branch === allBranches ? {} : { branch }),
  }
  const path = 'hrms/reports?' + new URLSearchParams(query)
  const { data, error, reload } = useReport<StaffReport>(path)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()

  // The server checks the role, writes the download in the audit log and sends the rows.
  async function download() {
    setBusy(true)
    setProblem('')
    try {
      const report = await request<StaffReport>('hrms/reports/download', token, query)
      const rows = report.tables.flatMap((table) => [
        [table.title],
        table.columns.map((column) => column.label),
        ...[...table.rows.map((row) => row.cells), ...(table.total ? [table.total] : [])].map(
          (cells) => cells.map((cell, i) => plainCell(cell, table.columns[i].kind)),
        ),
        [],
      ])
      const suffix = period === 'month' ? '-' + month : period === 'year' ? '-' + year : ''
      saveCsv(title.toLowerCase().replaceAll(' ', '-') + suffix + '.csv', [
        ...rows,
        ...report.notes.map((note) => [note]),
      ])
      setNotice('Report downloaded')
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  // The last answer stays on screen while a new one loads, but never under another report's name.
  const report = data?.report === name ? data : undefined
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Staff reports</h1>
          <p>Worked out from staff records, attendance, leave, the timetable and payroll.</p>
        </div>
      </header>
      <div className="staff-reports">
        <nav aria-label="Reports" className="panel">
          {open.map((x) => (
            <button
              key={x}
              aria-current={x === name ? 'page' : undefined}
              onClick={() => router.replace(`${paths['Staff reports']}?report=${x}`)}
            >
              {staffReports[x].title}
            </button>
          ))}
        </nav>
        <div className="staff-report">
          <div className="staff-report-bar">
            <h2>{title}</h2>
            <div className="finance-actions">
              {period === 'month' && (
                <Select
                  label="Month"
                  value={month}
                  onChange={setMonth}
                  options={monthsBefore(today.slice(0, 7), 25).map((m) => ({
                    value: m,
                    label: monthLabel(m),
                  }))}
                />
              )}
              {period === 'year' && (
                <Select
                  label="Year"
                  value={year}
                  onChange={setYear}
                  options={Array.from({ length: 6 }, (_, i) => ({
                    value: String(thisYear - i),
                    label: academicLabel(thisYear - i),
                  }))}
                />
              )}
              <BranchFilter value={branch} onChange={setBranch} />
              {schoolAdmin && (
                <Button
                  variant="secondary"
                  disabled={busy || !report}
                  onClick={() => void download()}
                >
                  <Download size={15} /> Download CSV
                </Button>
              )}
            </div>
          </div>
          {(problem || error) && (
            <div role="alert">
              {problem || error} <button onClick={() => void reload()}>Try again</button>
            </div>
          )}
          {!report && !error && <LoadingPanel label={title.toLowerCase()} />}
          {report && (
            <>
              {!!report.figures.length && (
                <div className="metrics">
                  {report.figures.map((figure) => (
                    <div className="metric" key={figure.label}>
                      <div>{figure.label}</div>
                      <div>
                        <b>{figure.value}</b>
                      </div>
                      {figure.note && <small>{figure.note}</small>}
                    </div>
                  ))}
                </div>
              )}
              {!!report.notes.length && (
                <ul className="staff-notes">
                  {report.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              )}
              {report.tables.map((table) => (
                <ReportTable key={table.title} table={table} />
              ))}
            </>
          )}
        </div>
      </div>
      {toast}
    </div>
  )
}
