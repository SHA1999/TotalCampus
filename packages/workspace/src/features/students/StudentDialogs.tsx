import { useState } from 'react'
import {
  type Enrollment,
  type SectionSeats,
  type SectionDraft,
  type PlacementEdit,
  grades,
} from '@campus/contracts'
import { Button, Dialog, Form, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useQuery } from '../../lib/useQuery'
import { academicYear, availableSeats } from './AcademicSections'

type Actions = {
  token: string
  close: () => void
  done: (message: string) => Promise<void>
}

export function CreateSection({ token, grade, year, close, done }: Actions & { grade: string; year?: number }) {
  const [id] = useState(() => crypto.randomUUID())
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [selectedGrade, setSelectedGrade] = useState(grade === 'All classes' ? '' : grade.slice(6))

  return (
    <Dialog
      title="Create section"
      close={() => {
        if (!saving) close()
      }}
    >
      <Form
        onSubmit={async (event) => {
          event.preventDefault()
          if (saving) return
          const form = new FormData(event.currentTarget)
          if (!selectedGrade) {
            setError('Select a class for this section.')
            return
          }
          const normalizedName = name.trim().toUpperCase()
          if (!/^[A-Z0-9]{1,12}$/.test(normalizedName)) {
            setError('Enter a section name of 1–12 letters or numbers.')
            return
          }
          setSaving(true)
          setError('')
          try {
            await request('erp/sections', token, {
              id,
              year: Number(form.get('year')),
              grade: Number(selectedGrade),
              name: normalizedName,
              capacity: Number(form.get('capacity')),
            } satisfies SectionDraft)
            await done('Section created')
          } catch (err) {
            setError((err as Error).message)
            setSaving(false)
          }
        }}
      >
        <fieldset disabled={saving}>
          <div className="grid student-dialog-grid">
            <p className="full student-dialog-copy">
              Set up a section for a class and academic year. Its capacity determines how many
              students can be placed in it.
            </p>
            <label>
              Academic year
              <input
                name="year"
                type="number"
                required
                min={2000}
                max={2100}
                step={1}
                defaultValue={year ?? new Date().getFullYear()}
              />
              <small>Starting year, e.g. 2026 for 2026–27.</small>
            </label>
            <label>
              Class
              <Select
                label="Class"
                name="grade"
                required
                placeholder="Select class"
                options={grades.map((label, i) => ({ label, value: String(i + 1) }))}
                value={selectedGrade}
                onChange={setSelectedGrade}
                disabled={saving}
              />
            </label>
            <label>
              Section name
              <input
                name="name"
                required
                maxLength={12}
                value={name}
                onChange={(event) => setName(event.target.value.toUpperCase())}
                placeholder="A"
                autoCapitalize="characters"
              />
              <small>Letters and numbers only.</small>
            </label>
            <label>
              Capacity
              <input
                name="capacity"
                type="number"
                required
                min={1}
                max={999}
                step={1}
                placeholder="30"
              />
              <small>Between 1 and 999 students.</small>
            </label>
          </div>
        </fieldset>
        {error && <div role="alert">{error}</div>}
        <footer>
          <Button type="button" variant="secondary" disabled={saving} onClick={close}>
            Cancel
          </Button>
          <Button disabled={saving}>{saving ? 'Creating…' : 'Create section'}</Button>
        </footer>
      </Form>
    </Dialog>
  )
}

export function EditPlacement({
  student,
  sections,
  token,
  close,
  done,
  reload,
  createSection,
}: Actions & {
  student: Enrollment
  sections: SectionSeats[]
  reload: () => Promise<void>
  createSection: () => void
}) {
  const previous = student.placement
  const [sectionId, setSectionId] = useState(previous?.sectionId ?? '')
  const [roll, setRoll] = useState(previous ? String(previous.roll) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Warns while typing. The server checks the number again when it saves.
  const { data: rolls } = useQuery<{ id: string; roll: number }[]>(
    sectionId ? 'erp/sections/' + sectionId + '/rolls' : undefined,
  )
  const currentYear = sections.find((section) => section.id === previous?.sectionId)?.year
  const eligible = sections.filter((s) => s.grade === student.grade && (!previous || s.year === currentYear))
  const selected = eligible.find((s) => s.id === sectionId)
  const current = previous?.sectionId === sectionId
  const full = selected && availableSeats(selected) <= 0 && !current
  const taken = (rolls ?? []).some((record) => record.id !== student.id && record.roll === Number(roll))
  const title = previous ? 'Edit placement' : 'Assign placement'

  return (
    <Dialog
      title={title}
      close={() => {
        if (!saving) close()
      }}
    >
      <Form
        onSubmit={async (event) => {
          event.preventDefault()
          if (saving) return
          if (!selected) {
            setError('Choose a section for this student’s class.')
            return
          }
          if (full || taken) {
            setError(
              full
                ? 'This section is full. Choose another section.'
                : 'This roll number is already in use. Choose another number.',
            )
            return
          }
          setSaving(true)
          setError('')
          try {
            await request('students/' + student.id + '/placement', token, {
              sectionId,
              roll: Number(roll),
              version: previous?.version ?? 0,
            } satisfies PlacementEdit)
            await done(previous ? 'Placement updated' : 'Placement assigned')
          } catch (err) {
            setError((err as Error).message)
            setSaving(false)
          }
        }}
      >
        <fieldset disabled={saving}>
          <div className="grid student-dialog-grid">
            <div className="full placement-student">
              <strong>{student.student}</strong>
              <small>
                {student.admissionNo} · Class {student.grade}
              </small>
            </div>
            {eligible.length ? (
              <>
                <label className="full">
                  Section
                  <Select
                    name="sectionId"
                    label="Section"
                    required
                    placeholder="Select section"
                    value={sectionId}
                    onChange={(value) => {
                      setSectionId(value)
                      setError('')
                    }}
                    disabled={saving}
                    options={eligible.map((s) => {
                      const seats = availableSeats(s)
                      return {
                        value: s.id,
                        label: `${s.name} · ${academicYear(s.year)} · ${seats} ${seats === 1 ? 'seat' : 'seats'} available`,
                      }
                    })}
                  />
                  <small>{previous && currentYear ? `Placement corrections stay in Class ${student.grade}, ${academicYear(currentYear)}. Use annual history for a new year.` : `Available sections are limited to Class ${student.grade}.`}</small>
                </label>
                {full && (
                  <p className="full student-inline-warning">
                    This section is full. Choose another section or{' '}
                    <button type="button" onClick={createSection} disabled={saving}>
                      create a new one
                    </button>
                    .
                  </p>
                )}
                <label className="full">
                  Roll number
                  <input
                    name="roll"
                    type="number"
                    required
                    min={1}
                    max={999}
                    step={1}
                    value={roll}
                    onChange={(event) => {
                      setRoll(event.target.value)
                      setError('')
                    }}
                    placeholder="1"
                  />
                  <small>Unique within the selected section, from 1 to 999.</small>
                </label>
                {taken && (
                  <p className="full student-inline-warning">
                    This roll number is already in use within the selected section.
                  </p>
                )}
              </>
            ) : (
              <p className="full student-dialog-copy">
                There are no sections for Class {student.grade}{currentYear ? ` in ${academicYear(currentYear)}` : ''} yet. Create a section before assigning this student.
              </p>
            )}
          </div>
        </fieldset>
        {error && (
          <div role="alert">
            {error}{' '}
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true)
                try {
                  await reload()
                } catch (err) {
                  setError((err as Error).message)
                  setSaving(false)
                }
              }}
            >
              Refresh roster
            </button>
          </div>
        )}
        <footer>
          <Button type="button" variant="secondary" disabled={saving} onClick={close}>
            Cancel
          </Button>
          {!eligible.length ? (
            <Button type="button" disabled={saving} onClick={createSection}>
              Create section
            </Button>
          ) : (
            <Button disabled={saving}>{saving ? 'Saving…' : 'Save placement'}</Button>
          )}
        </footer>
      </Form>
    </Dialog>
  )
}
