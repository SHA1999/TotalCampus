import { useState } from 'react'
import { LayoutGrid, Pencil } from 'lucide-react'
import { classTitle, type SectionSeats } from '@campus/contracts'
import { Pagination } from '@campus/ui'

export function academicYear(year: number) {
  return year + '–' + String(year + 1).slice(-2)
}

export function sectionLabel(section: SectionSeats) {
  return `${classTitle(section.grade)} · ${section.label} · ${academicYear(section.year)}`
}

export const availableSeats = (section: SectionSeats) => section.capacity - section.enrolled

export function AcademicSections({
  sections,
  selected,
  view,
  manage,
}: {
  sections: SectionSeats[]
  selected: string
  view: (section: SectionSeats) => void
  // Only for staff who may change sections.
  manage?: (section: SectionSeats) => void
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
              const { enrolled: occupied, archived } = section
              const seats = availableSeats(section)
              return (
                <article key={section.id} className="academic-card">
                  <button
                    className="academic-card-view"
                    onClick={() => view(section)}
                    aria-pressed={selected === section.id}
                    aria-label={`View students in ${sectionLabel(section)}, ${occupied} enrolled, ${seats} seats available${archived ? `, ${archived} archived` : ''}`}
                  >
                    <span className="academic-card-title">
                      <span>
                        <strong>
                          {classTitle(section.grade)} · {section.label}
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
                      <span>
                        {occupied} enrolled{archived > 0 && ` · ${archived} archived`}
                      </span>
                      <span>
                        {section.capacity} {section.capacity === 1 ? 'seat' : 'seats'}
                      </span>
                    </span>
                  </button>
                  {manage && (
                    <button
                      className="text-action academic-card-manage"
                      aria-label={'Manage section ' + sectionLabel(section)}
                      onClick={() => manage(section)}
                    >
                      <Pencil size={13} /> Manage section
                    </button>
                  )}
                </article>
              )
            })}
          </div>
          {total > count && <Pagination {...{ start, count, page, last, total, setPage }} />}
        </>
      )}
    </section>
  )
}
