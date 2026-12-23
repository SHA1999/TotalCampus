'use client'
import { useState } from 'react'
import {
  classTitle,
  attendanceStatuses,
  type AttendanceDay,
  type AttendanceSummary,
} from '@campus/contracts'
import { DatePicker, Select } from '@campus/ui'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { day as todayIs } from '@campus/workspace/lib/format'
import { useReport } from '@campus/workspace/features/forms/shared'

export function SummaryView() {
  const today = todayIs()
  const { data, error } = useReport<AttendanceDay>('erp/attendance?day=' + today)
  const [chosen, setChosen] = useState<string>()
  const [from, setFrom] = useState(today.slice(0, 8) + '01')
  const [to, setTo] = useState(today)
  const sectionId = chosen ?? data?.sections[0]?.id
  if (error) return <div role="alert">{error}</div>
  if (!data) return <LoadingPanel label="summary" />
  if (!sectionId) return <p className="finance-empty">No sections to report on this year.</p>
  return (
    <>
      <div className="grid attendance-filters">
        <label>
          Section
          <Select
            label="Section"
            value={sectionId}
            options={data.sections.map((s) => ({
              value: s.id,
              label: `${classTitle(s.grade)} · ${s.name}`,
            }))}
            onChange={setChosen}
          />
        </label>
        <DatePicker label="From" name="from" today={today} defaultValue={from} onChange={setFrom} />
        <DatePicker label="To" name="to" today={today} defaultValue={to} onChange={setTo} />
      </div>
      <SummaryTable sectionId={sectionId} from={from} to={to} />
    </>
  )
}

function SummaryTable({ sectionId, from, to }: { sectionId: string; from: string; to: string }) {
  const { data, error } = useReport<AttendanceSummary>(
    `erp/attendance/${sectionId}/summary?from=${from}&to=${to}`,
  )
  if (error) return <div role="alert">{error}</div>
  if (!data) return <LoadingPanel label="summary" />
  return (
    <>
      <p className="attendance-note">
        {data.registers} {data.registers === 1 ? 'day' : 'days'} marked. The percentage counts late
        as attended, a half day as half, and leave as not attended.
      </p>
      <div className="table-wrap finance-table">
        <table>
          <thead>
            <tr>
              <th>Student</th>
              <th>Days</th>
              {attendanceStatuses.map((status) => (
                <th key={status}>{status}</th>
              ))}
              <th>Attendance</th>
            </tr>
          </thead>
          <tbody>
            {data.students.map((row) => (
              <tr key={row.enrolmentId}>
                <td>
                  <strong>{row.student}</strong>
                  {row.roll !== null && <small>Roll {row.roll}</small>}
                </td>
                <td data-label="Days">{row.days}</td>
                {attendanceStatuses.map((status) => (
                  <td key={status} data-label={status}>
                    {row.counts[status]}
                  </td>
                ))}
                <td data-label="Attendance">
                  <strong>{row.percent === null ? '–' : row.percent + '%'}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.students.length && <p className="finance-empty">No students in this section.</p>}
    </>
  )
}
