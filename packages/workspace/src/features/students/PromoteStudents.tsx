import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { classTitle, nextClass, type SectionPromotion, type SectionSeats } from '@campus/contracts'
import { Button, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'
import { academicYear, availableSeats } from './AcademicSections'

const people = (count: number) => (count === 1 ? '1 student' : `${count} students`)

// Moves the ticked students of a section into a section of the next academic year.
export function PromoteStudents({
  section,
  sections,
  students,
  changed,
  back,
  create,
}: {
  section: SectionSeats
  sections: SectionSeats[]
  students: { id: string; version: number }[]
  changed: (message: string) => Promise<void>
  back: () => void
  create: (year: number, grade: number) => void
}) {
  const { token } = useWorkspace()
  // Reusing the ID on a retry stops a lost response from moving anyone twice.
  const [requestId] = useState(() => crypto.randomUUID())
  const higher = nextClass(section.grade)
  const [kind, setKind] = useState<SectionPromotion['kind']>(higher ? 'Promotion' : 'Repeat')
  const [target, setTarget] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const grade = kind === 'Promotion' && higher ? higher : section.grade
  const year = section.year + 1
  const choices = sections
    .filter((s) => s.year > section.year && s.grade === grade)
    .sort(
      (a, b) =>
        a.year - b.year ||
        // This year's branch comes first.
        Number(b.branchId === section.branchId) - Number(a.branchId === section.branchId) ||
        a.name.localeCompare(b.name),
    )
  const chosen = choices.find((s) => s.id === target)
  const free = chosen ? Math.max(0, availableSeats(chosen)) : 0
  const over = !!chosen && students.length > free

  async function save() {
    if (!chosen || saving) return
    setSaving(true)
    setError('')
    try {
      await request(`erp/sections/${section.id}/promote`, token, {
        requestId,
        sectionId: chosen.id,
        kind,
        students,
      } satisfies SectionPromotion)
      await changed(
        `${people(students.length)} moved to ${classTitle(grade)} ${chosen.label}, ${academicYear(chosen.year)}`,
      )
      back()
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  return (
    <>
      <div className="section-body">
        <button type="button" className="text-action section-back" disabled={saving} onClick={back}>
          <ArrowLeft size={15} /> Back to the section
        </button>
        <p className="section-note">
          Move {people(students.length)} to the next academic year. Do this once this year’s exams
          and attendance are finished, because they leave this section’s register. Their marks,
          attendance and fees are kept.
        </p>
        <div className="grid student-dialog-grid">
          <label className="full">
            Next year they
            <Select
              label="Next year they"
              value={kind}
              disabled={saving}
              onChange={(value) => {
                setKind(value as typeof kind)
                setTarget('')
                setError('')
              }}
              options={[
                ...(higher
                  ? [{ value: 'Promotion', label: `Go up to ${classTitle(higher)}` }]
                  : []),
                { value: 'Repeat', label: `Repeat ${classTitle(section.grade)}` },
              ]}
            />
            {!higher && (
              <small>
                {classTitle(section.grade)} is the last class. For students who are leaving, use
                Record leaving under Certificates.
              </small>
            )}
          </label>
          {choices.length ? (
            <label className="full">
              Section
              <Select
                label="Section"
                placeholder="Select section"
                value={target}
                disabled={saving}
                onChange={(value) => {
                  setTarget(value)
                  setError('')
                }}
                options={choices.map((s) => {
                  const seats = Math.max(0, availableSeats(s))
                  return {
                    value: s.id,
                    label: `${s.label} · ${academicYear(s.year)} · ${seats} free ${seats === 1 ? 'seat' : 'seats'}`,
                  }
                })}
              />
              <small>Roll numbers are given in the order of this year’s.</small>
            </label>
          ) : (
            <p className="full student-dialog-copy">
              {classTitle(grade)} has no section for {academicYear(year)} yet. Create it first.
            </p>
          )}
        </div>
      </div>
      {(error || over) && (
        <div role="alert">
          {error ||
            `Section ${chosen!.label} has ${free} free ${free === 1 ? 'seat' : 'seats'}, and you chose ${people(students.length)}.`}
        </div>
      )}
      <footer>
        <Button type="button" variant="secondary" disabled={saving} onClick={back}>
          Cancel
        </Button>
        <Button
          type="button"
          variant={choices.length ? 'secondary' : undefined}
          disabled={saving}
          onClick={() => create(year, grade)}
        >
          Create section
        </Button>
        {choices.length > 0 && (
          <Button type="button" disabled={saving || !chosen || over} onClick={() => void save()}>
            {saving ? 'Moving…' : `Move ${people(students.length)}`}
          </Button>
        )}
      </footer>
    </>
  )
}
