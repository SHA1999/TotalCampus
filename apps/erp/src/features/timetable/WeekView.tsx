'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Plus, Printer } from 'lucide-react'
import { classTitle, weekdays, type SchoolDay, type TimetableLesson } from '@campus/contracts'
import { Button, Select } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useReport } from '@campus/workspace/features/forms/shared'

const LessonDialog = dynamic(() => import('./SetupDialogs').then((m) => m.LessonDialog), {
  loading: () => <LoadingOverlay />,
})
type Slot = { weekday: number; period: number; lesson?: TimetableLesson }

export function WeekView({
  setup,
  canManage,
  notify,
}: {
  setup: SchoolDay
  canManage: boolean
  notify: (message: string) => void
}) {
  const { sections: all } = useWorkspace().data
  const sections = all.filter((s) => s.year === setup.year)
  const className = new Map(sections.map((s) => [s.id, `${classTitle(s.grade)} · ${s.label}`]))
  const subjects = new Map(setup.subjects.map((s) => [s.id, s.name]))
  const rooms = new Map(setup.rooms.map((r) => [r.id, r.name]))
  const teachers = new Map(setup.teachers.map((t) => [t.login, t.name]))
  const { data, error, reload } = useReport<{ lessons: TimetableLesson[] }>(
    'erp/timetable?year=' + setup.year,
  )
  // A class, or a teacher whose value starts with "teacher:".
  const [chosen, setChosen] = useState<string>()
  const [slot, setSlot] = useState<Slot>()
  const shown = chosen ?? sections[0]?.id
  if (!shown)
    return (
      <p className="finance-empty">
        Create a section for this academic year from Students to start its timetable.
      </p>
    )
  if (!data)
    return error ? <div role="alert">{error}</div> : <LoadingPanel label="weekly timetable" />
  const teacher = shown.startsWith('teacher:') ? shown.slice(8) : undefined
  const lessons = data.lessons.filter((x) =>
    teacher ? x.teacher === teacher : x.sectionId === shown,
  )
  const teaching = new Set(data.lessons.map((x) => x.teacher))
  const title = teacher ? teachers.get(teacher) : className.get(shown)
  const editable = canManage && !teacher
  return (
    <>
      <div className="finance-heading">
        <h2>{title}</h2>
        <div className="finance-actions no-print">
          <Select
            label="Class or teacher"
            value={shown}
            options={[
              ...sections.map((s) => ({ value: s.id, label: className.get(s.id)! })),
              ...setup.teachers
                .filter((t) => teaching.has(t.login))
                .map((t) => ({ value: 'teacher:' + t.login, label: 'Teacher · ' + t.name })),
            ]}
            onChange={setChosen}
          />
          <Button variant="secondary" onClick={() => window.print()}>
            <Printer size={16} /> Print
          </Button>
        </div>
      </div>
      {error && <div role="alert">{error}</div>}
      {editable && !setup.subjects.some((s) => s.active) && (
        <p className="finance-empty">Add a subject first, then choose a period to fill.</p>
      )}
      <div
        className="timetable-grid"
        role="region"
        aria-label={'Weekly timetable for ' + title}
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th scope="col">Period</th>
              {setup.days.map((day) => (
                <th scope="col" key={day}>
                  {weekdays[day - 1]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {setup.periods.map((period) => (
              <tr key={period.number}>
                <th scope="row">
                  {period.number}
                  <small>
                    {period.starts}–{period.ends}
                  </small>
                </th>
                {setup.days.map((day) => {
                  const lesson = lessons.find(
                    (x) => x.weekday === day && x.period === period.number,
                  )
                  const detail = lesson && (
                    <>
                      <strong>{subjects.get(lesson.subjectId)}</strong>
                      {teacher ? (
                        <small>{className.get(lesson.sectionId)}</small>
                      ) : (
                        lesson.teacher && (
                          <small>{teachers.get(lesson.teacher) ?? lesson.teacher}</small>
                        )
                      )}
                      {lesson.roomId && <small>{rooms.get(lesson.roomId)}</small>}
                    </>
                  )
                  const place = `${weekdays[day - 1]} period ${period.number}`
                  return (
                    <td key={day}>
                      {editable ? (
                        <button
                          aria-label={
                            lesson
                              ? `Edit ${subjects.get(lesson.subjectId)}, ${place}`
                              : 'Add lesson, ' + place
                          }
                          onClick={() => setSlot({ weekday: day, period: period.number, lesson })}
                        >
                          {detail ?? <Plus size={15} aria-hidden />}
                        </button>
                      ) : (
                        <div>{detail}</div>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {slot && (
        <LessonDialog
          {...slot}
          setup={setup}
          sectionId={shown}
          title={title!}
          close={() => setSlot(undefined)}
          done={(message) => {
            setSlot(undefined)
            notify(message)
            void reload()
          }}
        />
      )}
    </>
  )
}
