import { useState } from 'react'
import { weekdays, type FamilyRecord } from '@campus/contracts'
import { Tabs } from '@campus/ui'
import { pretty } from '@campus/workspace/lib/format'
import { Rows } from '@campus/workspace/features/forms/Rows'

export function TimetableView({ record, today }: { record: FamilyRecord; today: string }) {
  const days: string[] = [...record.days].sort().map((day) => weekdays[day - 1])
  const now = weekdays[(new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7]
  const [shown, setShown] = useState(days.includes(now) ? now : days[0])
  return (
    <>
      <section className="panel" aria-label="Timetable">
        <div className="toolbar">
          <Tabs values={days} value={shown} select={setShown} />
        </div>
        <Rows
          empty={`No lessons planned for ${shown}.`}
          columns={['Subject', 'Time', 'Teacher', 'Room']}
          rows={record.lessons
            .filter((x) => weekdays[x.weekday - 1] === shown)
            .map((x) => ({
              key: x.period,
              cells: [
                x.subject,
                `${x.starts} to ${x.ends}`,
                x.teacher ?? 'Not set',
                x.room ?? 'Not set',
              ],
            }))}
        />
      </section>
      <section className="panel" aria-label="Holidays">
        <div className="finance-heading">
          <h2>Coming holidays</h2>
        </div>
        <Rows
          empty="No holidays planned."
          columns={['Holiday', 'Date']}
          rows={record.holidays.map((x) => ({ key: x.day, cells: [x.name, pretty(x.day, true)] }))}
        />
      </section>
    </>
  )
}
