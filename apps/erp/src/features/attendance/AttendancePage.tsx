'use client'
import { useState } from 'react'
import { classTitle, type AttendanceDay } from '@campus/contracts'
import { DatePicker, Tabs } from '@campus/ui'
import { day as todayIs } from '@campus/workspace/lib/format'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { LeaveView } from './LeaveView'
import { RegisterView } from './RegisterView'
import { SummaryView } from './SummaryView'
import './attendance.css'

const views = ['Register', 'Summary', 'Leave'] as const

export function AttendancePage() {
  const [view, setView] = useState<string>('Register')
  const [day, setDay] = useState(() => todayIs())
  const [sectionId, setSectionId] = useState<string>()
  const { setNotice, toast } = useNotice()
  const { data, error, reload } = useReport<AttendanceDay>('erp/attendance?day=' + day)
  const section = data?.sections.find((s) => s.id === sectionId)
  const total = data?.sections.length ?? 0
  const marked = data?.sections.filter((s) => s.marked).length ?? 0

  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Attendance</h1>
          <p>Mark each section once a day, and record student leave.</p>
        </div>
      </header>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {section && data && view === 'Register' ? (
        <RegisterView
          key={section.id + data.day}
          section={section}
          day={data.day}
          back={() => setSectionId(undefined)}
          saved={() => {
            setNotice('Attendance saved')
            setSectionId(undefined)
            void reload()
          }}
        />
      ) : (
        <section className="panel" aria-label={view}>
          <div className="toolbar">
            <Tabs values={views} value={view} select={setView} />
            {view === 'Register' && (
              <div className="grid attendance-day">
                <DatePicker
                  label="Date"
                  name="day"
                  today={data?.today ?? day}
                  defaultValue={day}
                  onChange={setDay}
                />
              </div>
            )}
          </div>
          {view === 'Register' && !data && !error && <LoadingPanel label="attendance" />}
          {view === 'Register' && data && (
            <>
              {data.closed && <p className="attendance-note">{data.closed}</p>}
              {total ? (
                <>
                  <p className="attendance-note">
                    {marked} of {total} {total === 1 ? 'section' : 'sections'} marked
                  </p>
                  <div className="table-wrap finance-table">
                    <table>
                      <thead>
                        <tr>
                          <th>Section</th>
                          <th>Students</th>
                          <th>Present</th>
                          <th>Absent</th>
                          <th>Late</th>
                          <th>Half day</th>
                          <th>Leave</th>
                          <th aria-label="Actions" />
                        </tr>
                      </thead>
                      <tbody>
                        {data.sections.map((row) => {
                          const name = `${classTitle(row.grade)} · ${row.name}`
                          const value = (n: number) => (row.marked ? n : '–')
                          return (
                            <tr key={row.id}>
                              <td>
                                <strong>{name}</strong>
                              </td>
                              <td data-label="Students">{row.students}</td>
                              <td data-label="Present">{value(row.counts.Present)}</td>
                              <td data-label="Absent">{value(row.counts.Absent)}</td>
                              <td data-label="Late">{value(row.counts.Late)}</td>
                              <td data-label="Half day">{value(row.counts['Half day'])}</td>
                              <td data-label="Leave">{value(row.counts.Leave)}</td>
                              <td>
                                <button
                                  className="text-action"
                                  aria-label={
                                    (row.marked ? 'Open register for ' : 'Take attendance for ') +
                                    name
                                  }
                                  onClick={() => setSectionId(row.id)}
                                >
                                  {row.marked ? 'Open register' : 'Take attendance'}
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <p className="finance-empty">
                  No sections to mark for this academic year. Administrators see every section, and
                  class teachers see the sections assigned to them in Timetable.
                </p>
              )}
            </>
          )}
          {view === 'Summary' && <SummaryView />}
          {view === 'Leave' && <LeaveView notify={setNotice} />}
        </section>
      )}
      {toast}
    </div>
  )
}
