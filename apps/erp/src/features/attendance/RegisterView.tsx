'use client'
import { PersonAvatar } from '@campus/workspace/features/photos/Photos'
import { useState } from 'react'
import {
  classTitle,
  attendanceStatuses,
  type AttendanceDay,
  type AttendanceStatus,
  type Register,
  type RegisterCommand,
} from '@campus/contracts'
import { Button, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { pretty } from '@campus/workspace/lib/format'
import { useReport } from '@campus/workspace/features/forms/shared'

type Marks = Record<string, AttendanceStatus | undefined>

export function RegisterView({
  section,
  day,
  back,
  saved,
}: {
  section: AttendanceDay['sections'][number]
  day: string
  back: () => void
  saved: () => void
}) {
  const { token } = useWorkspace()
  const path = `erp/attendance/${section.id}`
  const { data, error, reload } = useReport<Register>(`${path}?day=${day}`)
  // Only what this person changed. Saved marks and approved leave come from the register.
  const [edits, setEdits] = useState<Marks>({})
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const { ask, confirmation } = useConfirmation()
  const name = `${classTitle(section.grade)} · ${section.name}`
  const students = data?.students ?? []
  const statusOf = (s: Register['students'][number]) =>
    edits[s.enrolmentId] ?? s.status ?? (s.onLeave ? 'Leave' : undefined)
  const left = students.filter((s) => !statusOf(s)).length
  const locked = saving || !!data?.closed

  async function leave() {
    const discard =
      !Object.keys(edits).length ||
      (await ask({
        title: 'Discard changes?',
        description: 'The marks you changed have not been saved.',
        action: 'Discard changes',
        destructive: true,
      }))
    if (discard) back()
  }
  async function save() {
    if (!data || left) return
    setSaving(true)
    setProblem('')
    try {
      const marks = students.map((s) => ({ enrolmentId: s.enrolmentId, status: statusOf(s)! }))
      const body = { version: data.version, marks } satisfies RegisterCommand
      await request(`${path}/${day}`, token, body)
      saved()
    } catch (err) {
      setProblem((err as Error).message)
      setSaving(false)
    }
  }
  return (
    <section className="panel" aria-label={'Register for ' + name}>
      <div className="finance-heading">
        <div>
          <button className="text-action" onClick={() => void leave()}>
            ← All sections
          </button>
          <h2>{name}</h2>
          <p>
            {pretty(day, true)}
            {data?.actor && ` · Last saved by ${data.actor}`}
          </p>
        </div>
        {!!students.length && !data?.closed && (
          <Button
            variant="secondary"
            disabled={saving || !left}
            onClick={() => {
              const rest = students.filter((s) => !statusOf(s))
              setEdits({
                ...edits,
                ...Object.fromEntries(rest.map((s) => [s.enrolmentId, 'Present' as const])),
              })
            }}
          >
            Mark the rest present
          </Button>
        )}
      </div>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {!data && !error && <LoadingPanel label="register" />}
      {data?.closed && <p className="attendance-note">{data.closed}</p>}
      {data && !students.length && (
        <p className="finance-empty">No students were in this section on this date.</p>
      )}
      <div className="register">
        {students.map((s) => (
          <fieldset key={s.enrolmentId} disabled={locked}>
            <legend>
              <span>{s.roll ?? '–'}</span>
              <PersonAvatar name={s.student} who={'enrolment:' + s.enrolmentId} />
              <span>
                {s.student}
                {s.onLeave && <small>Approved leave</small>}
              </span>
            </legend>
            <div className="register-marks">
              {attendanceStatuses.map((status) => (
                <label key={status} data-status={status}>
                  <input
                    type="radio"
                    name={s.enrolmentId}
                    checked={statusOf(s) === status}
                    onChange={() => setEdits({ ...edits, [s.enrolmentId]: status })}
                  />
                  {status}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      {problem && (
        <div role="alert">
          {problem} <button onClick={() => void reload()}>Refresh register</button>
        </div>
      )}
      {!!students.length && !data?.closed && (
        <div className="register-footer">
          <span role="status">
            {left
              ? `${left} ${left === 1 ? 'student' : 'students'} still to mark`
              : 'Everyone is marked'}
          </span>
          <Button disabled={saving || !!left} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save attendance'}
          </Button>
        </div>
      )}
      {confirmation}
    </section>
  )
}
