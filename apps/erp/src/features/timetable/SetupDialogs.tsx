'use client'
import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  weekdays,
  type LessonCommand,
  type Room,
  type RoomCommand,
  type SchoolDay,
  type Subject,
  type SubjectCommand,
  type TimetableLesson,
  type WeekCommand,
} from '@campus/contracts'
import { Button, Checkbox, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'

// The shared select needs a value for an empty choice.
const none = 'none'
const chosen = (value: FormDataEntryValue | null) => (value === none ? null : String(value))
// Keeps a saved choice in the list after it is turned off.
const options = (items: (Subject | Room)[], current?: string | null) =>
  items
    .filter((x) => x.active || x.id === current)
    .map((x) => ({ value: x.id, label: x.name + (x.active ? '' : ' (inactive)') }))

export function ItemDialog({
  kind,
  item,
  close,
  done,
}: {
  kind: 'subject' | 'room'
  item?: Subject | Room
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [active, setActive] = useState(item?.active ?? true)
  return (
    <ActionDialog
      title={(item ? 'Edit ' : 'New ') + kind}
      action={'Save ' + kind}
      close={close}
      submit={async (form, id) => {
        const body = {
          id: item?.id ?? id,
          name: String(form.get('name')),
          active,
          version: item?.version ?? 0,
        } satisfies SubjectCommand
        if (kind === 'room') {
          const room = { ...body, capacity: Number(form.get('capacity')) } satisfies RoomCommand
          await request('erp/rooms', token, room)
        } else await request('erp/subjects', token, body)
        done()
      }}
    >
      <label className="full">
        {kind === 'room' ? 'Room name' : 'Subject name'}
        <input
          name="name"
          required
          minLength={kind === 'room' ? 1 : 2}
          maxLength={60}
          defaultValue={item?.name}
        />
      </label>
      {kind === 'room' && (
        <label>
          Seats
          <input
            name="capacity"
            type="number"
            required
            min={1}
            max={999}
            defaultValue={item && 'capacity' in item ? item.capacity : 40}
          />
        </label>
      )}
      {item && (
        <label className="full timetable-check">
          <Checkbox checked={active} onCheckedChange={(value) => setActive(value === true)} />
          Available for new lessons
        </label>
      )}
    </ActionDialog>
  )
}

export function LessonDialog({
  setup,
  sectionId,
  title,
  weekday,
  period,
  lesson,
  close,
  done,
}: {
  setup: SchoolDay
  sectionId: string
  title: string
  weekday: number
  period: number
  lesson?: TimetableLesson
  close: () => void
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  const [clearing, setClearing] = useState(false)
  const slot = { weekday, period, stamp: lesson?.stamp ?? null }
  const path = 'erp/timetable/' + sectionId
  const subjects = options(setup.subjects, lesson?.subjectId)
  return (
    <ActionDialog
      title={`${title}, ${weekdays[weekday - 1]} period ${period}`}
      action={clearing ? 'Clear lesson' : 'Save lesson'}
      destructive={clearing}
      disabled={!subjects.length}
      close={close}
      submit={async (form) => {
        const next = clearing
          ? null
          : {
              subjectId: String(form.get('subject')),
              teacher: chosen(form.get('teacher')),
              roomId: chosen(form.get('room')),
            }
        await request(path, token, { ...slot, lesson: next } satisfies LessonCommand)
        done(clearing ? 'Lesson cleared' : 'Lesson saved')
      }}
    >
      {!subjects.length && (
        <p className="full finance-copy">Add a subject before filling the timetable.</p>
      )}
      {!clearing && (
        <>
          <label className="full">
            Subject
            <Select
              name="subject"
              label="Subject"
              options={subjects}
              defaultValue={lesson?.subjectId}
            />
          </label>
          <label>
            Teacher
            <Select
              name="teacher"
              label="Teacher"
              defaultValue={lesson?.teacher ?? none}
              options={[
                { value: none, label: 'Not assigned' },
                ...setup.teachers
                  .filter((t) => t.eligible || t.login === lesson?.teacher)
                  .map((t) => ({ value: t.login, label: t.name })),
              ]}
            />
          </label>
          <label>
            Room
            <Select
              name="room"
              label="Room"
              defaultValue={lesson?.roomId ?? none}
              options={[
                { value: none, label: 'Own classroom' },
                ...options(setup.rooms, lesson?.roomId),
              ]}
            />
          </label>
        </>
      )}
      {lesson && (
        <label className="full timetable-check">
          <Checkbox checked={clearing} onCheckedChange={(value) => setClearing(value === true)} />
          Remove this lesson from the timetable
        </label>
      )}
    </ActionDialog>
  )
}

type Row = { key: number; starts: string; ends: string }

export function WeekDialog({
  setup,
  close,
  done,
}: {
  setup: SchoolDay
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [days, setDays] = useState(setup.days)
  const [rows, setRows] = useState<Row[]>(
    setup.periods.map(({ number, starts, ends }) => ({ key: number, starts, ends })),
  )
  const next = useRef(setup.periods.length + 1)
  const change = (key: number, fields: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...fields } : row)))
  return (
    <ActionDialog
      title="Edit school day"
      action="Save school day"
      size="wide"
      close={close}
      disabled={!days.length}
      submit={async () => {
        const periods = rows.map(({ starts, ends }) => ({ starts, ends }))
        const body = { days, periods, version: setup.version } satisfies WeekCommand
        await request('erp/school-day', token, body)
        done()
      }}
    >
      <div className="full timetable-days" role="group" aria-label="Working days">
        {weekdays.map((name, i) => (
          <label key={name} className="timetable-check">
            <Checkbox
              checked={days.includes(i + 1)}
              onCheckedChange={(value) =>
                setDays(value === true ? [...days, i + 1] : days.filter((day) => day !== i + 1))
              }
            />
            {name}
          </label>
        ))}
      </div>
      <div className="full finance-lines paired">
        {rows.map((row, i) => (
          <div
            className="timetable-period"
            key={row.key}
            role="group"
            aria-label={`Period ${i + 1}`}
          >
            <span>Period {i + 1}</span>
            <input
              type="time"
              required
              aria-label="Start time"
              value={row.starts}
              onChange={(event) => change(row.key, { starts: event.target.value })}
            />
            <input
              type="time"
              required
              aria-label="End time"
              value={row.ends}
              onChange={(event) => change(row.key, { ends: event.target.value })}
            />
            <button
              type="button"
              className="icon"
              aria-label={`Remove period ${i + 1}`}
              disabled={rows.length === 1}
              onClick={() => setRows(rows.filter((x) => x.key !== row.key))}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={rows.length >= 12}
            onClick={() => setRows([...rows, { key: next.current++, starts: '', ends: '' }])}
          >
            <Plus size={16} /> Add period
          </Button>
        </div>
      </div>
    </ActionDialog>
  )
}

export function HolidayDialog({
  today,
  close,
  done,
}: {
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title="Add holiday"
      action="Save holiday"
      close={close}
      submit={async (form) => {
        const body = { action: 'add', day: form.get('day'), name: form.get('name') }
        await request('erp/holidays', token, body)
        done()
      }}
    >
      <label className="full">
        Holiday name
        <input name="name" required minLength={2} maxLength={80} />
      </label>
      <DatePicker label="Holiday date" name="day" required today={today} />
    </ActionDialog>
  )
}
