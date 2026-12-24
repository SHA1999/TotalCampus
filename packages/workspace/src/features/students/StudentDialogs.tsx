import { useState } from 'react'
import {
  classFromTitle,
  classOptions,
  classTitle,
  sectionName,
  nextRoll,
  type Enrollment,
  type SectionSeats,
  type SectionDraft,
  type PlacementEdit,
} from '@campus/contracts'
import { Button, Dialog, Form, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { branchOptions, useBranches } from '../branches/Branches'
import { useQuery } from '../../lib/useQuery'
import { academicYear, availableSeats } from './AcademicSections'

type Actions = {
  token: string
  close: () => void
  done: (message: string) => Promise<void>
}

export function CreateSection({
  token,
  grade,
  year,
  branch,
  close,
  done,
}: Actions & { grade: string; year?: number; branch?: string }) {
  const { open } = useBranches()
  const [id] = useState(() => crypto.randomUUID())
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [selectedGrade, setSelectedGrade] = useState(String(classFromTitle(grade) ?? ''))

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
          const normalizedName = sectionName.safeParse(name).data
          if (!normalizedName) {
            setError(
              'Use up to 12 letters and numbers. Words can have a space or hyphen between them.',
            )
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
              ...(form.get('branch') ? { branchId: String(form.get('branch')) } : {}),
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
            {open.length > 1 && (
              <label className="full">
                Branch
                <Select
                  label="Branch"
                  name="branch"
                  required
                  placeholder="Select branch"
                  defaultValue={open.some((b) => b.id === branch) ? branch : undefined}
                  options={branchOptions(open)}
                  disabled={saving}
                />
              </label>
            )}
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
                options={classOptions}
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
              <small>Up to 12 letters and numbers.</small>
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
  // What the person typed. Until then the form suggests a number for the chosen section.
  const [typed, setTyped] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Warns while typing. The server checks the number again when it saves.
  const {
    data: rolls,
    error: rollsError,
    loading: rollsLoading,
    reload: reloadRolls,
  } = useQuery<{ id: string; roll: number }[]>(
    sectionId ? 'erp/sections/' + sectionId + '/rolls' : undefined,
  )
  const currentYear = sections.find((section) => section.id === previous?.sectionId)?.year
  const { several, name: branchName } = useBranches()
  // Sections at the student's own branch come first.
  const eligible = sections
    .filter((s) => s.grade === student.grade && (!previous || s.year === currentYear))
    .sort(
      (a, b) => Number(b.branchId === student.branchId) - Number(a.branchId === student.branchId),
    )
  const selected = eligible.find((s) => s.id === sectionId)
  const current = previous?.sectionId === sectionId
  const full = selected && availableSeats(selected) <= 0 && !current
  // While another section loads, the last answer still belongs to the section before it.
  const used =
    rolls && !rollsLoading && !rollsError
      ? rolls.filter((record) => record.id !== student.id).map((record) => record.roll)
      : undefined
  // A student keeps their number when it is free, as in Manage section.
  const suggested =
    previous && (current || (used && !used.includes(previous.roll)))
      ? previous.roll
      : used && nextRoll(used)
  const roll = typed ?? String(suggested ?? '')
  const taken = used?.includes(Number(roll)) ?? false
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
          // The message for a full section or a used roll number is already beside its field.
          if (!selected || full || taken) return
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
            // Someone else may have just taken the number.
            void reloadRolls()
          }
        }}
      >
        <fieldset disabled={saving}>
          <div className="grid student-dialog-grid">
            <div className="full placement-student">
              <strong>{student.student}</strong>
              <small>
                {student.admissionNo} · {classTitle(student.grade)}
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
                      setTyped(undefined)
                      setError('')
                    }}
                    disabled={saving}
                    options={eligible.map((s) => {
                      const seats = availableSeats(s)
                      return {
                        value: s.id,
                        label: `${s.label} · ${academicYear(s.year)} · ${seats} ${seats === 1 ? 'seat' : 'seats'} available`,
                      }
                    })}
                  />
                  <small>
                    {previous && currentYear
                      ? `Placement corrections stay in ${classTitle(student.grade)}, ${academicYear(currentYear)}. Use annual history for a new year.`
                      : `Available sections are limited to ${classTitle(student.grade)}.`}
                  </small>
                </label>
                {several && selected && selected.branchId !== student.branchId && (
                  <p className="full student-dialog-copy" role="status">
                    This moves {student.student} from {branchName(student.branchId)} to{' '}
                    {branchName(selected.branchId)}.
                  </p>
                )}
                {full && (
                  <p className="full" role="alert">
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
                      setTyped(event.target.value)
                      setError('')
                    }}
                  />
                  <small>
                    {previous
                      ? 'Unique within the selected section, from 1 to 999.'
                      : 'The next free number is filled in when you choose a section. You can change it to any unused number from 1 to 999.'}
                  </small>
                </label>
                {taken && (
                  <p className="full" role="alert">
                    This roll number is already in use in the section. Choose another number.
                  </p>
                )}
              </>
            ) : (
              <p className="full student-dialog-copy">
                There are no sections for {classTitle(student.grade)}
                {currentYear ? ` in ${academicYear(currentYear)}` : ''} yet. Create a section before
                assigning this student.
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
            <Button disabled={saving || full || taken}>
              {saving ? 'Saving…' : 'Save placement'}
            </Button>
          )}
        </footer>
      </Form>
    </Dialog>
  )
}
