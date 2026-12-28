'use client'
import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  qualificationLevels,
  type StaffBackgroundCommand,
  type StaffRecords,
} from '@campus/contracts'
import { Button, Checkbox, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

type Qualification = StaffBackgroundCommand['qualifications'][number]
type Job = StaffBackgroundCommand['jobs'][number]
// A new row starts empty. The boxes keep what is typed, so a row only needs its key.
type Row<T> = { key: number; old?: T }

export function BackgroundDialog({
  id,
  name,
  today,
  old,
  close,
  done,
}: {
  id: string
  name: string
  today: string
  old: StaffRecords['background']
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const next = useRef(100)
  const [qualifications, setQualifications] = useState<Row<Qualification>[]>(
    () => old?.qualifications.map((x, key) => ({ key, old: x })) ?? [],
  )
  const [jobs, setJobs] = useState<Row<Job>[]>(
    () => old?.jobs.map((x, key) => ({ key, old: x })) ?? [],
  )
  return (
    <ActionDialog
      title={'Qualifications and experience of ' + name}
      action="Save qualifications"
      size="wide"
      close={close}
      submit={async (form) => {
        const text = (field: string) => String(form.get(field) ?? '').trim()
        const body = {
          qualifications: qualifications.map(({ key }) => ({
            level: text('level' + key) as Qualification['level'],
            name: text('name' + key),
            institution: text('institution' + key),
            year: Number(text('year' + key)) || null,
            result: text('result' + key),
          })),
          jobs: jobs.map(({ key }) => ({
            employer: text('employer' + key),
            role: text('role' + key),
            from: text('from' + key),
            to: text('to' + key),
            teaching: form.has('teaching' + key),
          })),
          subjects: text('subjects')
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
          version: old?.version ?? 0,
        } satisfies StaffBackgroundCommand
        if (body.subjects.length > 15) throw new Error('Enter up to 15 subjects.')
        if (body.subjects.some((x) => x.length < 2 || x.length > 60))
          throw new Error('Write each subject with 2 to 60 letters, separated by commas.')
        await request(`hrms/staff/${id}/background`, token, body)
        done()
      }}
    >
      <label className="full">
        Subjects this person can teach (optional)
        <input
          name="subjects"
          maxLength={500}
          placeholder="English, Social studies"
          defaultValue={old?.subjects.join(', ')}
        />
        <small>Separate them with commas.</small>
      </label>
      {qualifications.map((row, i) => (
        <div
          className="full staff-contact"
          role="group"
          aria-label={`Qualification ${i + 1}`}
          key={row.key}
        >
          <div className="staff-row-title">
            <strong>Qualification {i + 1}</strong>
            <button
              type="button"
              className="icon"
              aria-label={`Remove qualification ${i + 1}`}
              onClick={() => setQualifications((list) => list.filter((x) => x.key !== row.key))}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <div className="grid">
            <label>
              Level
              <Select
                name={'level' + row.key}
                label="Level"
                defaultValue={row.old?.level ?? 'Graduate'}
                options={[...qualificationLevels]}
              />
            </label>
            <label>
              Qualification
              <input
                name={'name' + row.key}
                required
                minLength={2}
                maxLength={100}
                placeholder="BA English, B.Ed, CTET"
                defaultValue={row.old?.name}
              />
            </label>
            <label>
              College or board (optional)
              <input
                name={'institution' + row.key}
                maxLength={100}
                defaultValue={row.old?.institution}
              />
            </label>
            <label>
              Year (optional)
              <input
                name={'year' + row.key}
                inputMode="numeric"
                pattern="(19[5-9]|20\d)\d"
                data-pattern-message="Enter the year with four digits, such as 2015."
                defaultValue={row.old?.year ?? ''}
              />
            </label>
            <label>
              Result (optional)
              <input
                name={'result' + row.key}
                maxLength={40}
                placeholder="72%"
                defaultValue={row.old?.result}
              />
            </label>
          </div>
        </div>
      ))}
      <div className="full">
        <Button
          type="button"
          variant="secondary"
          disabled={qualifications.length >= 15}
          onClick={() => setQualifications((list) => [...list, { key: next.current++ }])}
        >
          <Plus size={16} /> Add qualification
        </Button>
      </div>
      {jobs.map((row, i) => (
        <div
          className="full staff-contact"
          role="group"
          aria-label={`Earlier job ${i + 1}`}
          key={row.key}
        >
          <div className="staff-row-title">
            <strong>Earlier job {i + 1}</strong>
            <button
              type="button"
              className="icon"
              aria-label={`Remove earlier job ${i + 1}`}
              onClick={() => setJobs((list) => list.filter((x) => x.key !== row.key))}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <div className="grid">
            <label>
              Employer
              <input
                name={'employer' + row.key}
                required
                minLength={2}
                maxLength={100}
                defaultValue={row.old?.employer}
              />
            </label>
            <label>
              Role
              <input
                name={'role' + row.key}
                required
                minLength={2}
                maxLength={100}
                defaultValue={row.old?.role}
              />
            </label>
            <DatePicker
              label="First day"
              spoken={`First day of job ${i + 1}`}
              name={'from' + row.key}
              required
              today={today}
              max={today}
              defaultValue={row.old?.from}
            />
            <DatePicker
              label="Last day"
              spoken={`Last day of job ${i + 1}`}
              name={'to' + row.key}
              required
              today={today}
              max={today}
              defaultValue={row.old?.to}
            />
            <label className="check">
              <Checkbox name={'teaching' + row.key} defaultChecked={row.old?.teaching ?? true} />
              This was a teaching job
            </label>
          </div>
        </div>
      ))}
      <div className="full">
        <Button
          type="button"
          variant="secondary"
          disabled={jobs.length >= 20}
          onClick={() => setJobs((list) => [...list, { key: next.current++ }])}
        >
          <Plus size={16} /> Add earlier job
        </Button>
      </div>
    </ActionDialog>
  )
}
