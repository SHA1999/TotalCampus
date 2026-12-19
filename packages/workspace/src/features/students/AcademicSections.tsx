import { useState } from 'react'
import { LayoutGrid } from 'lucide-react'
import type { AnnualRecord, Enrollment, Section } from '@campus/contracts'
import { Pagination } from '@campus/ui'

export function academicYear(year: number) {
  return year + '–' + String(year + 1).slice(-2)
}

export function sectionLabel(section: Section) {
  return `Class ${section.grade} · ${section.name} · ${academicYear(section.year)}`
}

export function annualRecords(student: Enrollment): AnnualRecord[] {
  return student.history?.length ? student.history : [{
    id: student.id,
    year: null,
    grade: student.grade,
    kind: 'Admission',
    active: true,
    sectionId: student.placement?.sectionId ?? null,
    roll: student.placement?.roll ?? null,
  }]
}

export function sectionEnrolments(sectionId: string, students: Enrollment[]) {
  return students.flatMap(annualRecords).filter((record) => record.sectionId === sectionId)
}

export function availableSeats(section: Section, students: Enrollment[]) {
  return section.capacity - sectionEnrolments(section.id, students).length
}

export function AcademicSections({
  sections,
  students,
  selected,
  view,
}: {
  sections: Section[]
  students: Enrollment[]
  selected: string
  view: (section: Section) => void
}) {
  const [requestedPage, setPage] = useState(0)
  const count = 6
  const total = sections.length
  const last = Math.max(0, Math.ceil(total / count) - 1)
  const page = Math.min(requestedPage, last)
  const start = page * count

  return (
    <section className="panel academic-sections" aria-labelledby="academic-sections-title">
      <div className="student-panel-header">
        <div>
          <h2 id="academic-sections-title">Academic sections</h2>
          <p>Class sections by academic year, including archived enrolments and capacity.</p>
        </div>
        <span className="student-panel-count">
          {total} {total === 1 ? 'section' : 'sections'}
        </span>
      </div>
      {!total ? (
        <div className="academic-empty">
          <span className="metric-icon">
            <LayoutGrid size={20} />
          </span>
          <div>
            <strong>No sections created</strong>
            <p>Sections define the available places for students in each class.</p>
          </div>
        </div>
      ) : (
        <>
          <div className="academic-grid">
            {sections.slice(start, start + count).map((section) => {
              const records = sectionEnrolments(section.id, students)
              const occupied = records.length
              const archived = records.filter((record) => !record.active).length
              const seats = section.capacity - occupied
              return (
                <button
                  key={section.id}
                  className="academic-card"
                  onClick={() => view(section)}
                  aria-pressed={selected === section.id}
                  aria-label={`View students in ${sectionLabel(section)}, ${occupied} enrolled, ${seats} seats available${archived ? `, ${archived} archived` : ''}`}
                >
                  <span className="academic-card-title">
                    <span>
                      <strong>
                        Class {section.grade} · {section.name}
                      </strong>
                      <small>{academicYear(section.year)}</small>
                    </span>
                    <span className={'badge ' + (seats > 0 ? 's4' : 's2')}>
                      {seats > 0 ? `${seats} available` : 'Full'}
                    </span>
                  </span>
                  <span className="academic-progress">
                    <span style={{ width: `${(occupied / section.capacity) * 100}%` }} />
                  </span>
                  <span className="academic-occupancy">
                    <span>{occupied} enrolled{archived > 0 && ` · ${archived} archived`}</span>
                    <span>
                      {section.capacity} {section.capacity === 1 ? 'seat' : 'seats'}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
          {total > count && <Pagination {...{ start, count, page, last, total, setPage }} />}
        </>
      )}
    </section>
  )
}
