'use client'
import { useEffect, useRef, useState } from 'react'
import { Check, Clock3, GraduationCap, LayoutGrid, Plus, Search, X } from 'lucide-react'
import { type Enrollment, type Section, grades } from '@campus/contracts'
import { Button, Pagination, Select } from '@campus/ui'
import { PersonAvatar } from '../photos/Photos'
import { pretty } from '../../lib/format'
import { useWorkspace } from '../../layouts/workspace'
import { CreateSection, EditPlacement } from './StudentDialogs'
import { AcademicSections, academicYear, availableSeats, sectionLabel } from './AcademicSections'
import { StudentRecordDialog } from './StudentRecordDialog'
import { CopyIdentifier } from './CopyIdentifier'
import './students.css'

const all = 'all'
const pending = 'pending'

export function StudentRoster() {
  const { data, token, refresh, busy } = useWorkspace()
  const { permissions, students } = data
  const sections = [...data.sections].sort(
    (a, b) => b.year - a.year || a.grade - b.grade || a.name.localeCompare(b.name),
  )
  const byId = new Map(sections.map((section) => [section.id, section]))
  const [grade, setGrade] = useState('All classes')
  const [q, setQ] = useState('')
  const [requestedPage, setPage] = useState(0)
  const [filter, setFilter] = useState(all)
  const [creating, setCreating] = useState(false)
  const [placing, setPlacing] = useState<Enrollment | null>(null)
  const [recordId, setRecordId] = useState<string>()
  const [notice, setNotice] = useState('')
  const roster = useRef<HTMLElement>(null)

  const filteredSections = sections.filter(
    (s) => grade === 'All classes' || grade === 'Class ' + s.grade,
  )
  const search = q.trim().toLowerCase()
  const people = students.filter((s) => {
    if (grade !== 'All classes' && grade !== 'Class ' + s.grade) return false
    if (![s.student, s.admissionNo, s.course, s.studentId].join(' ').toLowerCase().includes(search))
      return false
    if (filter === pending) return !s.placement
    return filter === all || s.placement?.sectionId === filter
  })
  const count = 8
  const total = people.length
  const last = Math.max(0, Math.ceil(total / count) - 1)
  const page = Math.min(requestedPage, last)
  const start = page * count
  const placed = students.filter((s) => !!s.placement).length
  const metrics = [
    { label: 'Enrolled students', value: students.length, Icon: GraduationCap },
    { label: 'Placed students', value: placed, Icon: Check },
    { label: 'Awaiting placement', value: students.length - placed, Icon: Clock3 },
    {
      label: 'Available seats',
      value: sections.reduce((sum, s) => sum + availableSeats(s, students), 0),
      Icon: LayoutGrid,
    },
  ]

  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timeout)
  }, [notice])

  async function reloadRoster() {
    if (!(await refresh())) throw new Error('The roster could not be refreshed. Try again.')
  }

  async function done(message: string) {
    try {
      await reloadRoster()
    } catch {
      throw new Error(`${message}. The roster could not be refreshed. Try again.`)
    }
    setCreating(false)
    setPlacing(null)
    setNotice(message)
  }

  function filterSection(section: Section) {
    setGrade('Class ' + section.grade)
    setFilter(section.id)
    setQ('')
    setPage(0)
    roster.current?.focus({ preventScroll: true })
    roster.current?.scrollIntoView({ block: 'start' })
  }

  function clearFilters() {
    setQ('')
    setGrade('All classes')
    setPage(0)
    setFilter(all)
  }

  return (
    <div className="student-roster">
      <header className="heading">
        <div>
          <h1>Students</h1>
          <p>Manage permanent student records, class sections and roll numbers.</p>
        </div>
        {permissions.manageAcademics && (
          <Button disabled={busy} onClick={() => setCreating(true)}>
            <Plus size={17} /> Create section
          </Button>
        )}
      </header>

      <div className="metrics student-metrics">
        {metrics.map(({ Icon, label, value }, i) => (
          <div className={'metric m' + i} key={label}>
            <div>
              <span className="metric-icon">
                <Icon size={16} />
              </span>
              {label}
            </div>
            <div>
              <b>{value}</b>
            </div>
          </div>
        ))}
      </div>

      <section className="panel" aria-labelledby="student-roster-title" ref={roster} tabIndex={-1}>
        <div className="student-panel-header">
          <div>
            <h2 id="student-roster-title">Student roster</h2>
            <p>
              {permissions.manageAcademics
                ? 'Open a student record or update their class placement.'
                : 'View student enrolments and placements.'}
            </p>
          </div>
          <span className="student-panel-count">
            {total} {total === 1 ? 'student' : 'students'}
          </span>
        </div>
        <div className="toolbar student-toolbar">
          <label className="search">
            <Search size={17} />
            <input
              aria-label="Search"
              placeholder="Search students…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setPage(0)
              }}
            />
            {q ? (
              <button
                aria-label="Clear search"
                onClick={() => {
                  setQ('')
                  setPage(0)
                }}
              >
                <X size={16} />
              </button>
            ) : (
              <kbd>Ctrl K</kbd>
            )}
          </label>
          <div className="tools">
            <Select
              label="Filter class"
              options={['All classes', ...grades]}
              value={grade}
              onChange={(value) => {
                setGrade(value)
                setPage(0)
                if (
                  filter !== all &&
                  filter !== pending &&
                  value !== 'All classes' &&
                  'Class ' + byId.get(filter)?.grade !== value
                )
                  setFilter(all)
              }}
            />
            <Select
              label="Filter section"
              options={[
                { value: all, label: 'All sections' },
                { value: pending, label: 'Pending placement' },
                ...filteredSections.map((s) => ({ value: s.id, label: sectionLabel(s) })),
              ]}
              value={filter}
              onChange={(value) => {
                setFilter(value)
                setPage(0)
              }}
            />
          </div>
        </div>
        {total ? (
          <>
            <div className="table-wrap student-table">
              <table>
                <thead>
                  <tr>
                    {[
                      'Student',
                      'Class',
                      'Section / year',
                      'Roll no.',
                      'Enrolled',
                      'Course',
                      'Placement',
                    ].map((title) => (
                      <th key={title} scope="col">
                        {title}
                      </th>
                    ))}
                    {permissions.manageAcademics && (
                      <th scope="col">
                        <span className="student-visually-hidden">Actions</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {people.slice(start, start + count).map((s) => {
                    const section = s.placement && byId.get(s.placement.sectionId)
                    const person = (
                      <>
                        <PersonAvatar name={s.student} who={'enrolment:' + s.id} />
                        <span>
                          {s.student}
                          <small>{s.admissionNo}</small>
                        </span>
                      </>
                    )
                    return (
                      <tr key={s.id}>
                        <td className="student-name">
                          <div className="roster-identity">
                            {permissions.manageAcademics && s.studentId ? (
                              <button
                                className="person"
                                aria-label={'Open student record for ' + s.student}
                                disabled={busy}
                                onClick={() => setRecordId(s.studentId)}
                              >
                                {person}
                              </button>
                            ) : (
                              <div className="person">{person}</div>
                            )}
                            {s.studentId && (
                              <CopyIdentifier
                                value={s.studentId}
                                label="Student ID"
                                owner={s.student}
                                compact
                              />
                            )}
                          </div>
                        </td>
                        <td className="student-grade">Class {s.grade}</td>
                        <td className="student-section" data-label="Section">
                          {section ? (
                            <>
                              <strong>{section.name}</strong>
                              <small>{academicYear(section.year)}</small>
                            </>
                          ) : (
                            <span className="student-dash">—</span>
                          )}
                        </td>
                        <td className="student-roll" data-label="Roll no.">
                          {s.placement?.roll ?? <span className="student-dash">—</span>}
                        </td>
                        <td className="student-enrolled" data-label="Enrolled">
                          {pretty(s.enrolled, true)}
                        </td>
                        <td className="student-course" data-label="Course">
                          {s.course}
                        </td>
                        <td className="student-status">
                          <span className={'badge ' + (s.placement ? 's4' : 's2')}>
                            <i />
                            {s.placement ? 'Placed' : 'Pending placement'}
                          </span>
                        </td>
                        {permissions.manageAcademics && (
                          <td className="student-action">
                            <button
                              className="text-action"
                              disabled={busy}
                              onClick={() => setPlacing(s)}
                            >
                              {s.placement ? 'Edit placement' : 'Assign placement'}
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination {...{ start, count, page, last, total, setPage }} />
          </>
        ) : (
          <div className="empty student-empty">
            <Search size={24} />
            <b>{students.length ? 'No matching records' : 'No enrolled students'}</b>
            <p>
              {students.length
                ? 'Try another search or change the filters.'
                : 'Students will appear here when their admission is confirmed.'}
            </p>
            {students.length > 0 && (
              <Button variant="secondary" onClick={clearFilters}>
                Clear all filters
              </Button>
            )}
          </div>
        )}
      </section>

      <AcademicSections
        sections={sections}
        students={students}
        selected={filter}
        view={filterSection}
      />
      {creating && (
        <CreateSection token={token} grade={grade} close={() => setCreating(false)} done={done} />
      )}
      {placing && (
        <EditPlacement
          student={placing}
          sections={sections}
          students={students}
          token={token}
          close={() => setPlacing(null)}
          done={done}
          reload={async () => {
            await reloadRoster()
            setPlacing(null)
          }}
          createSection={() => {
            setGrade('Class ' + placing.grade)
            setFilter(all)
            setPlacing(null)
            setCreating(true)
          }}
        />
      )}
      {recordId && permissions.manageAcademics && (
        <StudentRecordDialog
          studentId={recordId}
          token={token}
          close={() => setRecordId(undefined)}
          refreshRoster={reloadRoster}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          <Check size={17} />
          {notice}
        </div>
      )}
    </div>
  )
}
