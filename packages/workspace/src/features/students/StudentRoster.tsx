'use client'
import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Clock3,
  GraduationCap,
  KeyRound,
  LayoutGrid,
  Pencil,
  Plus,
  Search,
  Upload,
  UsersRound,
  X,
} from 'lucide-react'
import {
  grades,
  classFromTitle,
  classTitle,
  toQuery,
  type Enrollment,
  type RepeatedGuardian,
  type SectionSeats,
  type StudentPage,
  type StudentSummary,
} from '@campus/contracts'
import { Button, Pagination, Select } from '@campus/ui'
import { allBranches, BranchFilter, useBranches } from '../branches/Branches'
import { PersonAvatar } from '../photos/Photos'
import { pretty } from '../../lib/format'
import { useWorkspace } from '../../layouts/workspace'
import { LoadingPanel } from '../../layouts/Loading'
import { useQuery, useSettled } from '../../lib/useQuery'
import { CreateSection, EditPlacement } from './StudentDialogs'
import { AcademicSections, academicYear, availableSeats, sectionLabel } from './AcademicSections'
import { SectionManager } from './SectionManager'
import { StudentRecordDialog } from './StudentRecordDialog'
import { SignInsDialog } from './SignInsDialog'
import { SlipsDialog } from './SlipsDialog'
import { RepeatedParents } from '../families/RepeatedParents'
import { ImportDialog } from '../forms/ImportDialog'
import './students.css'

const all = 'all'
const pending = 'pending'

export function StudentRoster() {
  const { data, token, refresh, version, busy } = useWorkspace()
  const { permissions } = data
  const sections = [...data.sections].sort(
    (a, b) => b.year - a.year || a.grade - b.grade || a.name.localeCompare(b.name),
  )
  const byId = new Map(sections.map((section) => [section.id, section]))
  const [grade, setGrade] = useState('All classes')
  const [q, setQ] = useState('')
  const [requestedPage, setPage] = useState(0)
  const [filter, setFilter] = useState(all)
  const { several, name: branchName } = useBranches()
  const [branch, setBranch] = useState(allBranches)
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  const [signIns, setSignIns] = useState<'all' | 'slips'>()
  const [joining, setJoining] = useState(false)
  const [placing, setPlacing] = useState<Enrollment | null>(null)
  const [managingId, setManagingId] = useState<string>()
  const [recordId, setRecordId] = useState<string>()
  const [notice, setNotice] = useState('')
  const roster = useRef<HTMLElement>(null)

  const managing = managingId ? byId.get(managingId) : undefined
  const shownSection = byId.get(filter)
  const filteredSections = sections.filter(
    (s) =>
      (grade === 'All classes' || grade === classTitle(s.grade)) &&
      (branch === allBranches || s.branchId === branch),
  )
  const count = 8
  const search = useSettled(q)
  const {
    data: found,
    error,
    loading,
  } = useQuery<StudentPage>(
    'students' +
      toQuery({
        q: search,
        grade: classFromTitle(grade),
        section: filter === all ? undefined : filter,
        branch: branch === allBranches ? undefined : branch,
        page: requestedPage,
        size: count,
      }),
    version,
  )
  const { data: totals } = useQuery<StudentSummary>('students/summary', version)
  const { data: repeated, reload: reloadRepeated } = useQuery<RepeatedGuardian[]>(
    permissions.manageAcademics ? 'erp/guardians/repeated' : undefined,
    version,
  )
  const people = found?.rows ?? []
  const total = found?.total ?? 0
  const last = Math.max(0, Math.ceil(total / count) - 1)
  const page = Math.min(requestedPage, last)
  const start = page * count
  // Fewer rows than before can leave the page number past the end.
  useEffect(() => {
    if (found && requestedPage > last) setPage(last)
  }, [found, requestedPage, last])
  const metrics = [
    { label: 'Enrolled students', value: totals?.students, Icon: GraduationCap },
    { label: 'Placed students', value: totals?.placed, Icon: Check },
    { label: 'Awaiting placement', value: totals && totals.students - totals.placed, Icon: Clock3 },
    {
      label: 'Available seats',
      value: sections.reduce((sum, s) => sum + availableSeats(s), 0),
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

  function filterSection(section: SectionSeats) {
    setBranch(allBranches)
    setGrade(classTitle(section.grade))
    setFilter(section.id)
    setQ('')
    setPage(0)
    roster.current?.focus({ preventScroll: true })
    roster.current?.scrollIntoView({ block: 'start' })
  }

  function clearFilters() {
    setQ('')
    setGrade('All classes')
    setBranch(allBranches)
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
          <div className="finance-actions">
            {/* An import also adds each family to CRM, so it needs both roles. */}
            {permissions.crmWrite && (
              <Button variant="secondary" disabled={busy} onClick={() => setImporting(true)}>
                <Upload size={17} /> Import students
              </Button>
            )}
            {!!repeated?.length && (
              <Button variant="secondary" disabled={busy} onClick={() => setJoining(true)}>
                <UsersRound size={17} /> Repeated parents ({repeated.length})
              </Button>
            )}
            {/* Families have nothing to sign in to without one of these. */}
            {permissions.installed.some((app) => app === 'Portal' || app === 'LMS') && (
              <Button variant="secondary" disabled={busy} onClick={() => setSignIns('all')}>
                <KeyRound size={17} /> Sign-ins
              </Button>
            )}
            <Button disabled={busy} onClick={() => setCreating(true)}>
              <Plus size={17} /> Create section
            </Button>
          </div>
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
              <b>{value ?? '…'}</b>
            </div>
          </div>
        ))}
      </div>

      <section
        className="panel"
        aria-labelledby="student-roster-title"
        aria-busy={loading || q.trim() !== search}
        ref={roster}
        tabIndex={-1}
      >
        <div className="student-panel-header">
          <div>
            <h2 id="student-roster-title">Student roster</h2>
            <p>
              {permissions.manageAcademics
                ? 'Open a student record or update their class placement.'
                : 'View student enrolments and placements.'}
            </p>
          </div>
          <div className="student-panel-side">
            <span className="student-panel-count">
              {total} {total === 1 ? 'student' : 'students'}
            </span>
            {shownSection && permissions.manageAcademics && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setManagingId(shownSection.id)}
              >
                <Pencil size={14} /> Edit section {shownSection.name}
              </Button>
            )}
          </div>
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
            <BranchFilter
              value={branch}
              onChange={(value) => {
                setBranch(value)
                setPage(0)
                if (
                  value !== allBranches &&
                  byId.has(filter) &&
                  byId.get(filter)!.branchId !== value
                )
                  setFilter(all)
              }}
            />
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
                  byId.get(filter)?.grade !== classFromTitle(value)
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
        {error && <div role="alert">{error}</div>}
        {!found ? (
          !error && <LoadingPanel label="students" />
        ) : total ? (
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
                  {people.map((s) => {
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
                          </div>
                        </td>
                        <td className="student-grade">{classTitle(s.grade)}</td>
                        <td className="student-section" data-label="Section">
                          {section ? (
                            <>
                              <strong>{section.name}</strong>
                              <small>
                                {academicYear(section.year)}
                                {several && ` · ${branchName(section.branchId)}`}
                              </small>
                            </>
                          ) : (
                            <>
                              <span className="student-dash">—</span>
                              {several && <small>{branchName(s.branchId)}</small>}
                            </>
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
            <b>{totals?.students ? 'No matching records' : 'No enrolled students'}</b>
            <p>
              {totals?.students
                ? 'Try another search or change the filters.'
                : 'Students will appear here when their admission is confirmed.'}
            </p>
            {!!totals?.students && (
              <Button variant="secondary" onClick={clearFilters}>
                Clear all filters
              </Button>
            )}
          </div>
        )}
      </section>

      <AcademicSections
        sections={branch === allBranches ? sections : sections.filter((s) => s.branchId === branch)}
        selected={filter}
        view={filterSection}
        manage={permissions.manageAcademics ? (section) => setManagingId(section.id) : undefined}
      />
      {/* Editing one placement takes over the screen and then returns to the section. */}
      {managing && !placing && (
        <SectionManager
          section={managing}
          sections={sections}
          close={() => setManagingId(undefined)}
          edit={setPlacing}
          changed={async (message) => {
            await reloadRoster()
            setNotice(message)
          }}
          removed={async () => {
            if (filter === managing.id) setFilter(all)
            setManagingId(undefined)
            setNotice('Section deleted')
            await refresh()
          }}
        />
      )}
      {creating && (
        <CreateSection
          token={token}
          grade={grade}
          branch={branch}
          close={() => setCreating(false)}
          done={done}
        />
      )}
      {importing && (
        <ImportDialog
          kind="students"
          close={() => setImporting(false)}
          done={(saved) => {
            setImporting(false)
            setNotice(saved === 1 ? '1 student imported' : `${saved} students imported`)
            void refresh()
          }}
        />
      )}
      {signIns === 'all' && (
        <SignInsDialog slips={() => setSignIns('slips')} close={() => setSignIns(undefined)} />
      )}
      {signIns === 'slips' && (
        <SlipsDialog
          first={filter}
          back={() => setSignIns('all')}
          close={() => setSignIns(undefined)}
        />
      )}
      {joining && (
        <RepeatedParents
          groups={repeated ?? []}
          token={token}
          close={() => setJoining(false)}
          joined={async (name) => {
            await reloadRepeated()
            setNotice(`The records of ${name} are joined`)
          }}
        />
      )}
      {placing && (
        <EditPlacement
          student={placing}
          sections={sections}
          token={token}
          close={() => setPlacing(null)}
          done={done}
          reload={async () => {
            await reloadRoster()
            setPlacing(null)
          }}
          createSection={() => {
            setGrade(classTitle(placing.grade))
            setFilter(all)
            setPlacing(null)
            setManagingId(undefined)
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
