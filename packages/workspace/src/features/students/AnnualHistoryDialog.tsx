import { useRef, useState } from 'react'
import { ArrowRight, CalendarDays, GraduationCap } from 'lucide-react'
import { type Enrollment, type Progression, type Section } from '@campus/contracts'
import { Button, Dialog, Form, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { academicYear, annualRecords, availableSeats, sectionEnrolments } from './AcademicSections'

export function AnnualHistoryDialog({
  student,
  students,
  sections,
  token,
  manage,
  close,
  done,
  reload,
  createSection,
}: {
  student: Enrollment
  students: Enrollment[]
  sections: Section[]
  token: string
  manage: boolean
  close: () => void
  done: (message: string) => Promise<void>
  reload: () => Promise<void>
  createSection: (grade: number, year: number) => void
}) {
  const records = annualRecords(student)
  const active = records.find((record) => record.active)
  const currentSection = sections.find((section) => section.id === student.placement?.sectionId)
  const currentYear = active?.year ?? currentSection?.year
  const canProgress = !!student.placement?.version && currentYear !== undefined && currentYear < 2100

  const [kind, setKind] = useState<Progression['kind']>()
  const [sectionId, setSectionId] = useState('')
  const [roll, setRoll] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const attempt = useRef<{ signature: string; requestId: string } | null>(null)

  const promotion = kind === 'Promotion'
  const targetGrade = student.grade + (promotion ? 1 : 0)
  const eligible = sections.filter((section) => section.grade === targetGrade && currentYear !== undefined && section.year > currentYear)
  const selected = eligible.find((section) => section.id === sectionId)
  const full = selected && availableSeats(selected, students) <= 0
  const taken = sectionEnrolments(sectionId, students).some((record) => record.roll === Number(roll))
  const title = kind ? (promotion ? 'Promote student' : 'Repeat class') : 'Annual enrolment history'

  function choose(next: Progression['kind']) {
    setKind(next)
    setSectionId('')
    setRoll('')
    setError('')
    attempt.current = null
  }

  function addSection() {
    if (currentYear !== undefined) createSection(targetGrade, selected?.year ?? currentYear + 1)
  }

  return <Dialog title={title} close={() => { if (!saving) close() }}>
    {!kind ? (
      <>
        <div className="annual-history">
          <div className="placement-student">
            <strong>{student.student}</strong>
            <small>{student.admissionNo} · Current Class {student.grade}</small>
          </div>
          {manage && (
            <div className="annual-controls">
              {canProgress ? <>
                <p>Start a later academic year by promoting the student or repeating their current class.</p>
                <div>
                  {student.grade < 12 && <Button onClick={() => choose('Promotion')}><GraduationCap size={16} /> Promote student</Button>}
                  <Button variant="secondary" onClick={() => choose('Repeat')}>Repeat class</Button>
                </div>
              </> : <p>{student.placement ? 'No later academic year is available for progression.' : 'Assign a section and roll number before starting progression.'}</p>}
            </div>
          )}
          <div className="annual-list-header"><h3>Annual records</h3><small>{records.length} {records.length === 1 ? 'record' : 'records'}</small></div>
          <ol className="annual-list">
            {records.map((record) => {
              const section = sections.find((item) => item.id === record.sectionId)
              const year = record.year ?? section?.year
              return <li className="annual-card" key={record.id}>
                <div className="annual-card-title">
                  <span><CalendarDays size={16} /><strong>{year !== undefined ? academicYear(year) : 'Academic year pending'}</strong></span>
                  <span className={'badge ' + (record.active ? 's4' : 's1')}><i />{record.active ? 'Current' : 'Archived'}</span>
                </div>
                <div className="annual-card-details">
                  <div><strong>Class {record.grade}</strong><small>{section ? 'Section ' + section.name : 'Placement pending'}</small></div>
                  <div><strong>{record.roll ? `Roll no. ${record.roll}` : 'Roll no. —'}</strong><small>{record.kind}</small></div>
                </div>
              </li>
            })}
          </ol>
        </div>
        <footer><Button variant="secondary" onClick={close}>Done</Button></footer>
      </>
    ) : <Form onSubmit={async (event) => {
      event.preventDefault()
      if (saving) return
      if (!manage || !canProgress || !student.placement || !selected || targetGrade > 12) {
        setError('Choose a valid section in a later academic year.')
        return
      }
      if (full || taken) {
        setError(full ? 'This section is full. Choose another section.' : 'This roll number is already in use. Choose another number.')
        return
      }
      const command = { sectionId, roll: Number(roll), version: student.placement.version, kind }
      const signature = JSON.stringify(command)
      if (attempt.current?.signature !== signature) attempt.current = { signature, requestId: crypto.randomUUID() }
      setSaving(true)
      setError('')
      try {
        await request('students/' + student.id + '/progress', token, { ...command, requestId: attempt.current.requestId } satisfies Progression)
        await done(promotion ? 'Student promoted' : 'Class repeated')
      } catch (err) {
        setError((err as Error).message)
        setSaving(false)
      }
    }}>
      <fieldset disabled={saving}>
        <div className="grid student-dialog-grid">
          <div className="full placement-student"><strong>{student.student}</strong><small>{student.admissionNo}</small></div>
          <div className="full progression-summary">
            <div><small>Current enrolment</small><strong>Class {student.grade}</strong><span>{currentYear !== undefined && academicYear(currentYear)}</span></div>
            <ArrowRight size={19} />
            <div><small>New enrolment</small><strong>Class {targetGrade}</strong><span>{selected ? academicYear(selected.year) : 'Later year'}</span></div>
          </div>
          {eligible.length ? <>
            <label className="full">
              Section
              <Select label="Section" name="sectionId" required placeholder="Select section" value={sectionId} onChange={(value) => {setSectionId(value); setError('')}} disabled={saving} options={eligible.map((section) => {
                const seats = availableSeats(section, students)
                return {value: section.id, label: `${section.name} · ${academicYear(section.year)} · ${seats} ${seats === 1 ? 'seat' : 'seats'} available`}
              })} />
              <small>Sections for Class {targetGrade} in a later academic year.</small>
            </label>
            {full && <p className="full student-inline-warning">This section is full. Choose another section or <button type="button" disabled={saving} onClick={addSection}>create a new one</button>.</p>}
            <label className="full">
              Roll number
              <input type="number" min={1} max={999} step={1} required name="roll" value={roll} onChange={(event) => {setRoll(event.target.value); setError('')}} placeholder="1" />
              <small>Unique within the selected section, from 1 to 999.</small>
            </label>
            {taken && <p className="full student-inline-warning">This roll number has already been used in the selected section.</p>}
            <div className="full progression-effects">
              <strong>After confirmation</strong>
              <p>The new annual enrolment and Class {targetGrade} course take effect immediately with fresh course progress. The previous enrolment, section and roll number are retained in annual history. Existing admission fees stay with the original enrolment.</p>
            </div>
          </> : <p className="full student-dialog-copy">There are no later sections for Class {targetGrade} yet. Create one before continuing.</p>}
        </div>
      </fieldset>
      {error && <div role="alert">{error}{' '}<button type="button" disabled={saving} onClick={async () => {
        setSaving(true)
        try { await reload() } catch (err) {setError((err as Error).message); setSaving(false)}
      }}>Refresh roster</button></div>}
      <footer>
        <Button variant="secondary" type="button" disabled={saving} onClick={() => {setKind(undefined); setError('')}}>Cancel</Button>
        {eligible.length ? <Button disabled={saving}>{saving ? 'Saving…' : promotion ? 'Confirm promotion' : 'Confirm repeat'}</Button> : <Button type="button" disabled={saving} onClick={addSection}>Create section</Button>}
      </footer>
    </Form>}
  </Dialog>
}
