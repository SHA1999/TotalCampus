'use client'
import { CRMPage, crmPages } from './crm'
import { StaffLogin } from './crm-editor'
import {
  ChartColumn,
  ContactRound,
  Handshake,
  ListChecks,
  MessagesSquare,
  PhoneCall,
  Settings,
} from 'lucide-react'
import { LessonPreview } from './lesson'
import { useEffect, useState, useRef } from 'react'
import {
  Banknote,
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  ClipboardList,
  Clock3,
  Columns3,
  GraduationCap,
  Inbox,
  List,
  Menu,
  PanelLeft,
  Plus,
  RefreshCw,
  School as SchoolIcon,
  Search,
  Users,
  Wallet,
  X,
  Check,
  ArrowRight,
} from 'lucide-react'
import {
  stages,
  grades,
  type Enquiry,
  type Enrollment,
  type School,
  type Workspace,
} from '@campus/contracts'
import {
  Avatar,
  DateText,
  Dialog,
  Editor,
  Select,
  Source,
  Sparkline,
  StageBadge,
  day,
  money,
  pretty,
  request,
  short,
} from './ui'

const pages = ['Admissions', 'Follow-ups', 'Students', 'Fees', 'Learning'] as const
type Page = (typeof pages)[number] | (typeof crmPages)[number]
const crmIcons = [
  MessagesSquare,
  ContactRound,
  Handshake,
  ListChecks,
  PhoneCall,
  ChartColumn,
  Settings,
]
const icons = [Inbox, CalendarCheck, Users, Wallet, BookOpen]
const help = [
  'Manage enquiries and track each student through admission.',
  'Plan calls and visits for open enquiries.',
  'Review admitted students and their class placements.',
  'Track admission fees and record simulated payments.',
  'Preview each student’s class lesson and check their progress.',
]
const names = { maple: 'Maple Grove School', cedar: 'Cedar Heights School' }
const count = 8
const todayOrLate = (e: Enquiry) => e.stage !== 'Admitted' && e.followUp && e.followUp <= day()
function Logo() {
  return (
    <div className="brand">
      <svg width="35" height="35" viewBox="0 0 40 40" aria-hidden>
        <rect width="40" height="40" rx="11" fill="#5c50de" />
        <path fill="white" d="M4 14 20 6l16 8-16 8zm5 5 9 4.5V34L9 28zm22 0-9 4.5V34l9-6z" />
      </svg>
      TotalCampus
    </div>
  )
}
export default function Home() {
  const [data, setData] = useState<Workspace>(),
    [token, setToken] = useState('')
  const [login, setLogin] = useState(false)
  const [requireLogin, setRequireLogin] = useState(false)
  const [inboxLead, setInboxLead] = useState<string>()
  const [section, setSection] = useState<Page>('Admissions')
  const [stage, setStage] = useState('All stages'),
    [grade, setGrade] = useState('All classes'),
    [q, setQ] = useState(''),
    [page, setPage] = useState(0),
    [board, setBoard] = useState(false)
  const [schoolMenu, setSchoolMenu] = useState(false),
    [drawer, setDrawer] = useState(false),
    [compact, setCompact] = useState(false)
  const [editing, setEditing] = useState<Enquiry | 'new' | null>(null),
    [paying, setPaying] = useState<Enrollment | null>(null)
  const [lesson, setLesson] = useState<Enrollment | null>(null)
  const [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const sequence = useRef(0)
  const find = useRef<HTMLInputElement>(null)
  const learning = section === 'Learning'
  const admissions = section === 'Admissions',
    follow = section === 'Follow-ups',
    roster = !admissions && !follow
  function reset() {
    setStage('All stages')
    setGrade('All classes')
    setQ('')
    setPage(0)
  }
  function open(p: Page) {
    setInboxLead(undefined)
    setSection(p)
    reset()
    setDrawer(false)
    setBoard(false)
    setNotice('')
  }
  async function load(which?: School, auth?: string) {
    const step = ++sequence.current
    setError('')
    setBusy(true)
    try {
      const ticket = which
        ? (await request<{ token: string }>('demo', undefined, { school: which })).token
        : auth || token
      const payload = await request<Workspace>('workspace', ticket)
      if (sequence.current !== step) return
      setToken(ticket)
      setData(payload)
      if (which || auth) {
        setLogin(false)
        sessionStorage.setItem('tc-school', payload.school)
        open('Admissions')
        setEditing(null)
        setPaying(null)
        setSchoolMenu(false)
      }
    } catch (err) {
      if (sequence.current === step) {
        setError((err as Error).message)
        if ((err as Error).message.includes('sign-in required')) setRequireLogin(true)
      }
    } finally {
      if (sequence.current === step) setBusy(false)
    }
  }
  useEffect(() => {
    request<{ mode: string }>('health')
      .then((r) => {
        if (r.mode === 'staff') setRequireLogin(true)
        else void load(sessionStorage.getItem('tc-school') === 'cedar' ? 'cedar' : 'maple')
      })
      .catch(() => setError('The demo API is unavailable.'))
    const onkey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawer(false)
      if ((e.metaKey || e.ctrlKey) && e.key === 'k' && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        find.current?.focus()
      }
    }
    window.addEventListener('keydown', onkey)
    return () => window.removeEventListener('keydown', onkey)
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])
  function done(message: string) {
    setEditing(null)
    setPaying(null)
    setNotice(message)
    reset()
    void load()
  }
  if (!data && requireLogin)
    return (
      <div className="loading">
        <Logo />
        <section className="panel sign">
          <StaffLogin submit={(t) => load(undefined, t)} />
          {error && <p role="alert">{error}</p>}
        </section>
      </div>
    )
  if (!data)
    return (
      <div className="loading">
        <Logo />
        {error ? (
          <>
            <div role="alert">{error}</div>
            <button className="secondary" onClick={() => load('maple')}>
              Try again
            </button>
          </>
        ) : (
          <p>Opening school workspace…</p>
        )}
      </div>
    )
  const { enquiries, students } = data
  const admin = data.crm.role === 'Admin'
  const write = data.crm.role !== 'Viewer'
  const crm = crmPages.find((p) => p === section)
  const accountMenu = () => {
    if (data.crm.staffOnly) setLogin(true)
    else setSchoolMenu(true)
  }
  const waiting = enquiries.filter((e) => todayOrLate(e))
  const extra = students.filter((s) => !s.paid)
  const filters = (e: Enquiry) =>
    (grade === 'All classes' || grade === 'Class ' + e.grade) &&
    (stage === 'All stages' || e.stage === stage)
  const match = (str: string) => str.toLowerCase().includes(q.trim().toLowerCase())
  const list = enquiries.filter(
    (e) =>
      filters(e) &&
      match([e.student, e.guardian, e.phone, e.source].join(' ')) &&
      (!follow || (e.followUp && e.stage !== 'Admitted')),
  )
  if (follow) list.sort((a, b) => a.followUp!.localeCompare(b.followUp!))
  const people = students.filter(
    (s) =>
      (grade === 'All classes' || grade === 'Class ' + s.grade) &&
      match([s.student, s.admissionNo, s.course].join(' ')),
  )
  const total = roster ? people.length : list.length
  const last = Math.max(0, Math.ceil(total / count) - 1),
    start = Math.min(page, last) * count
  const metrics = [
    { title: 'Total enquiries', items: enquiries, value: 'All stages', Icon: ClipboardList },
    {
      title: 'New enquiries',
      items: enquiries.filter((e) => e.stage === 'New'),
      value: 'New',
      Icon: Inbox,
    },
    {
      title: 'Visits scheduled',
      items: enquiries.filter((e) => e.stage === 'Visit scheduled'),
      value: 'Visit scheduled',
      Icon: CalendarDays,
    },
    {
      title: 'Admitted',
      items: enquiries.filter((e) => e.stage === 'Admitted'),
      value: 'Admitted',
      Icon: GraduationCap,
    },
  ]
  const entry = (s: Enrollment) => enquiries.find((e) => e.id === s.enquiryId)!
  const payment = async () => {
    if (!paying || busy) return
    setBusy(true)
    try {
      await request('students/' + paying.id + '/demo-receipt', token, {})
      done('Demo payment recorded')
    } catch (err) {
      setError((err as Error).message)
      setPaying(null)
      setBusy(false)
    }
  }
  return (
    <div className={'shell ' + (drawer ? 'expanded ' : '') + (compact ? 'compact' : '')}>
      {drawer && (
        <button
          className="overlay"
          onClick={() => setDrawer(false)}
          aria-label="Close navigation"
        />
      )}
      <aside>
        <div className="logo-row">
          <Logo />
          <button
            className="icon mobile"
            onClick={() => setDrawer(false)}
            aria-label="Hide navigation"
          >
            <X />
          </button>
        </div>
        <button className="school-picker" onClick={accountMenu} aria-label="Switch schools">
          <span className="school-icon">
            <Building2 size={18} />
          </span>
          <span className="info">
            <strong>{data.name}</strong>
            <small>{data.crm.staffOnly ? 'Staff workspace' : 'Demo workspace'}</small>
          </span>
          <ChevronsUpDown size={15} />
        </button>
        <nav>
          {([...pages.slice(0, 2), ...crmPages, ...pages.slice(2)] as Page[]).map((p) => {
            const ci = crmPages.findIndex((c) => p === c)
            if (ci >= 0) {
              const Icon = crmIcons[ci]
              const todo = data.crm.tasks.filter((t) => !t.done && t.due <= day()).length
              return (
                <div key={p}>
                  {!ci && <small className="group">CRM</small>}
                  <button aria-current={section === p ? 'page' : undefined} onClick={() => open(p)}>
                    <Icon size={17} />
                    {p}
                    {p === 'Tasks' && todo > 0 && <span className="pill">{todo}</span>}
                  </button>
                </div>
              )
            }
            const i = pages.findIndex((x) => x === p)
            if (!admin && ['Students', 'Fees', 'Learning'].includes(p)) return null
            const Icon = icons[i]
            return (
              <div key={p}>
                {(i === 0 || i === 2) && (
                  <small className="group">{!i ? 'Admissions' : 'School'}</small>
                )}
                <button aria-current={section === p ? 'page' : undefined} onClick={() => open(p)}>
                  <Icon size={18} />
                  {p}
                  {i === 1 && waiting.length > 0 && (
                    <span className="pill" title="Due or overdue">
                      {waiting.length}
                    </span>
                  )}
                </button>
              </div>
            )
          })}
        </nav>
        <div className="aside-bottom">
          <div className="school-sketch" aria-hidden>
            <svg
              viewBox="0 0 216 94"
              fill="none"
              stroke="currentColor"
              strokeLinejoin="round"
              strokeWidth="1.45"
            >
              <path d="M0 91H216M32 91V48h43v43m66 0V48h43v43M28 48v-6h47m66 0h47v6h-4M75 91V37h66v54M64 37l44-23 44 23zM80 32l28-14 28 14M108 14V1l20 3-20 4M70 91v-5h76v5M81 86V52h7v34m40 0V52h7v34M98 86V69a10 10 0 0120 0v17M91 86V57m34 0v29M108 68v18" />
              <circle cx="108" cy="46" r="6" />
              <path d="M108 42v4h4M16 91V70m0 10l-4-5m4 2l5-6M197 91V61m0 16l5-7m-5 2l-4-6" />
              <ellipse cx="16" cy="68" rx="9" ry="16" />
              <ellipse cx="197" cy="64" rx="10" ry="19" />
              {[40, 52, 64, 148, 160, 172].map((x) => (
                <path key={x} d={'M' + x + ' 55h5v10h-5z m0 17h5v10h-5z'} />
              ))}
            </svg>
          </div>
          <div className="profile">
            <span className="avatar tone0">{short(data.operator)}</span>
            <span className="info">
              <strong>{data.operator}</strong>
              <small>{data.crm.role === 'Admin' ? 'School administrator' : data.crm.role}</small>
            </span>
          </div>
        </div>
      </aside>
      <main>
        <div className="bar">
          <button
            className="icon desktop"
            onClick={() => setCompact(!compact)}
            aria-label="Toggle sidebar"
          >
            <PanelLeft size={18} />
          </button>
          <button
            className="icon mobile"
            onClick={() => setDrawer(true)}
            aria-label="Open navigation"
          >
            <Menu />
          </button>
          <span className="sep" />
          <button className="crumb" onClick={accountMenu}>
            {data.name}
            <ChevronDown size={13} />
          </button>
          <ChevronRight className="crumb-arrow" size={14} />
          <span>{section}</span>
          <div className="bar-end">
            <button className="mobile-school" onClick={accountMenu}>
              {data.name.split(' ')[0]} · {data.crm.staffOnly ? 'Staff' : 'Demo'}
            </button>
            <span className="date">
              <CalendarDays size={16} />
              {pretty(day(), true)}
            </span>
            <button
              aria-label="Refresh data"
              title="Refresh data"
              onClick={() => load()}
              disabled={busy}
              className="icon"
            >
              <RefreshCw size={16} className={busy ? 'spin' : ''} />
            </button>
            <button className="avatar tone0" aria-label="Change demo school" onClick={accountMenu}>
              {short(data.operator)}
            </button>
          </div>
        </div>
        <div className="content">
          {error && (
            <div role="alert">
              {error}
              <button onClick={() => setLogin(true)}>Sign in</button>
            </div>
          )}
          {crm ? (
            <CRMPage
              page={crm}
              key={data.school + crm + token.slice(-10)}
              initial={inboxLead}
              data={data}
              token={token}
              refresh={() => load()}
            />
          ) : (
            <>
              <header className="heading">
                <div>
                  <h1>{section}</h1>
                  <p>{help[pages.findIndex((x) => x === section)]}</p>
                </div>
                {write && (admissions || follow) && (
                  <button className="primary" disabled={busy} onClick={() => setEditing('new')}>
                    <Plus size={18} />
                    New enquiry
                  </button>
                )}
              </header>
              {admissions && (
                <div className="metrics">
                  {metrics.map(({ Icon, title, items, value }, i) => (
                    <button
                      className={'metric m' + i}
                      key={title}
                      onClick={() => {
                        reset()
                        setStage(stage === value ? 'All stages' : value)
                      }}
                      aria-pressed={stage === value && stage !== 'All stages'}
                    >
                      <div>
                        <span className="metric-icon">
                          <Icon size={17} />
                        </span>
                        {title}
                      </div>
                      <div>
                        <b>{items.length}</b>
                        <Sparkline idx={i} list={items} />
                      </div>
                    </button>
                  ))}
                </div>
              )}
              {!admissions && (
                <div className="banner">
                  <span className="metric-icon">
                    {follow ? (
                      <Clock3 />
                    ) : section === 'Fees' ? (
                      <Banknote />
                    ) : section === 'Students' ? (
                      <GraduationCap />
                    ) : (
                      <BookOpen />
                    )}
                  </span>
                  <div>
                    <b>
                      {follow
                        ? waiting.length + ' due or overdue'
                        : section === 'Fees'
                          ? money(extra.reduce((v, s) => v + s.amount, 0)) + ' outstanding'
                          : section === 'Students'
                            ? students.length + ' enrolled students'
                            : new Set(students.map((s) => s.course)).size + ' active courses'}
                    </b>
                    <p>
                      {follow
                        ? 'Open an enquiry to update the follow-up date or stage.'
                        : section === 'Fees'
                          ? 'Admission fees only. Payments are simulated.'
                          : section === 'Students'
                            ? 'Select a student to see the original enquiry.'
                            : 'Each class includes one sample maths lesson.'}
                    </p>
                  </div>
                </div>
              )}
              <section className="panel">
                <div className="toolbar">
                  <label className="search">
                    <Search size={17} />
                    <input
                      aria-label="Search"
                      placeholder={roster ? 'Search students…' : 'Search enquiries…'}
                      ref={find}
                      value={q}
                      onChange={(e) => {
                        setQ(e.target.value)
                        setPage(0)
                      }}
                    />
                    {q ? (
                      <button
                        onClick={() => {
                          setQ('')
                          setPage(0)
                        }}
                        aria-label="Clear search"
                      >
                        <X size={16} />
                      </button>
                    ) : (
                      <kbd>⌘ K</kbd>
                    )}
                  </label>
                  <div className="tools">
                    {!roster && (
                      <Select
                        label="Filter stage"
                        options={[
                          'All stages',
                          ...stages.filter((s) => !follow || s !== 'Admitted'),
                        ]}
                        value={stage}
                        onChange={(v) => {
                          setPage(0)
                          setStage(v)
                        }}
                      />
                    )}
                    <Select
                      label="Filter class"
                      options={['All classes', ...grades]}
                      value={grade}
                      onChange={(v) => {
                        setPage(0)
                        setGrade(v)
                      }}
                    />
                    {admissions && (
                      <div className="toggle">
                        <button
                          onClick={() => setBoard(false)}
                          aria-pressed={!board}
                          title="List view"
                          aria-label="List view"
                        >
                          <List size={18} />
                        </button>
                        <button
                          onClick={() => setBoard(true)}
                          aria-pressed={board}
                          title="Board view"
                          aria-label="Board view"
                        >
                          <Columns3 size={17} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                {total === 0 ? (
                  <div className="empty">
                    <Search />
                    <b>No matching records</b>
                    <p>Try another search or change the filters.</p>
                    <button className="secondary" onClick={reset}>
                      Clear all filters
                    </button>
                  </div>
                ) : board ? (
                  <div className="board">
                    {stages
                      .filter((s) => stage === 'All stages' || stage === s)
                      .map((s) => {
                        const col = list.filter((e) => e.stage === s)
                        return (
                          <div key={s} className="lane">
                            <div>
                              <StageBadge stage={s} />
                              <span>{col.length}</span>
                            </div>
                            {col.map((e) => (
                              <button key={e.id} onClick={() => setEditing(e)}>
                                <b>{e.student}</b>
                                <small>
                                  Class {e.grade} · {e.source}
                                </small>
                                <DateText entry={e} />
                              </button>
                            ))}
                          </div>
                        )
                      })}
                  </div>
                ) : (
                  <>
                    <div className="table-wrap">
                      <table className={roster ? 'roster' : undefined}>
                        <thead>
                          <tr>
                            {(roster
                              ? [
                                  'Student',
                                  'Class',
                                  'Enrolled',
                                  section === 'Fees' ? 'Fee amount' : 'Course',
                                  section === 'Fees' ? 'Payment' : learning ? 'Progress' : 'Access',
                                  '',
                                ]
                              : ['Student', 'Class', 'Guardian', 'Source', 'Stage', 'Follow-up', '']
                            ).map((c) => (
                              <th key={c}>{c}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {roster
                            ? people.slice(start, start + count).map((s) => (
                                <tr
                                  key={s.id}
                                  onClick={() => (learning ? setLesson(s) : setEditing(entry(s)))}
                                >
                                  <td>
                                    <button className="person">
                                      <Avatar name={s.student} />
                                      <span>
                                        {s.student}
                                        <small>{s.admissionNo}</small>
                                      </span>
                                    </button>
                                  </td>
                                  <td>Class {s.grade}</td>
                                  <td>{pretty(s.enrolled, true)}</td>
                                  <td>{section === 'Fees' ? money(s.amount) : s.course}</td>
                                  <td>
                                    <span
                                      className={
                                        'badge ' +
                                        (section === 'Fees' && !s.paid
                                          ? 's2'
                                          : learning && !s.lessonComplete
                                            ? 's0'
                                            : 's4')
                                      }
                                    >
                                      <i />
                                      {section === 'Fees'
                                        ? s.paid
                                          ? 'Paid'
                                          : 'Due'
                                        : learning
                                          ? s.lessonComplete
                                            ? 'Completed'
                                            : 'Assigned'
                                          : 'Active'}
                                    </span>
                                  </td>
                                  <td>
                                    {learning ? (
                                      <button className="text-action">
                                        {s.lessonComplete ? 'Review lesson' : 'Open lesson'}
                                      </button>
                                    ) : section === 'Fees' && !s.paid ? (
                                      <button
                                        className="text-action"
                                        onClick={(ev) => {
                                          ev.stopPropagation()
                                          setPaying(s)
                                        }}
                                      >
                                        Record payment
                                      </button>
                                    ) : (
                                      <ChevronRight size={17} />
                                    )}
                                  </td>
                                </tr>
                              ))
                            : list.slice(start, start + count).map((e) => (
                                <tr key={e.id} onClick={() => setEditing(e)}>
                                  <td>
                                    <button className="person">
                                      <Avatar name={e.student} />
                                      {e.student}
                                    </button>
                                  </td>
                                  <td>Class {e.grade}</td>
                                  <td>
                                    <span className="guardian">
                                      {e.guardian}
                                      <small>
                                        +91 {e.phone.slice(0, 5)} {e.phone.slice(5)}
                                      </small>
                                    </span>
                                  </td>
                                  <td>
                                    <Source source={e.source} />
                                  </td>
                                  <td>
                                    <StageBadge stage={e.stage} />
                                  </td>
                                  <td>
                                    <DateText entry={e} />
                                  </td>
                                  <td>
                                    <ChevronRight size={17} />
                                  </td>
                                </tr>
                              ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="paginate">
                      <span>
                        Showing {start + 1}–{Math.min(start + count, total)} of {total}
                      </span>
                      <div>
                        <button
                          onClick={() => setPage(Math.max(0, page - 1))}
                          disabled={!start}
                          aria-label="Previous page"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        {Array.from({ length: last + 1 }, (_, n) => n)
                          .filter((n) => Math.abs(n - start / count) < 3)
                          .map((n) => (
                            <button
                              key={n}
                              aria-current={n === start / count ? 'page' : undefined}
                              onClick={() => setPage(n)}
                            >
                              {n + 1}
                            </button>
                          ))}
                        <button
                          onClick={() => setPage(page + 1)}
                          disabled={page >= last}
                          aria-label="Next page"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </div>
      </main>
      {editing && (
        <Editor
          readonly={!write}
          inbox={
            editing === 'new'
              ? undefined
              : () => {
                  const id = editing.id
                  setEditing(null)
                  open('Inbox')
                  setInboxLead(id)
                }
          }
          entry={editing === 'new' ? undefined : editing}
          token={token}
          close={() => setEditing(null)}
          done={done}
        />
      )}
      {login && (
        <Dialog title="Staff sign-in" close={() => setLogin(false)}>
          <StaffLogin submit={(t) => load(undefined, t)} close={() => setLogin(false)} />
          {data.crm.staffOnly && (
            <footer>
              <button
                className="text-action"
                onClick={() => {
                  sequence.current++
                  setToken('')
                  setLogin(false)
                  setData(undefined)
                  setRequireLogin(true)
                  setError('')
                  setEditing(null)
                  setLesson(null)
                  setPaying(null)
                }}
              >
                Sign out
              </button>
            </footer>
          )}
        </Dialog>
      )}
      {schoolMenu && (
        <Dialog title="Switch demo school" close={() => setSchoolMenu(false)}>
          <div className="switcher">
            <p>Each fictional school has its own records. Use sample data only.</p>
            {(['maple', 'cedar'] as const).map((key) => (
              <button key={key} disabled={busy} onClick={() => load(key)}>
                <SchoolIcon size={20} />
                {names[key]}
                {key === data.school ? <Check size={18} /> : <ArrowRight size={18} />}
              </button>
            ))}
            <button
              onClick={() => {
                setSchoolMenu(false)
                setLogin(true)
              }}
            >
              Staff sign-in
              <ArrowRight size={18} />
            </button>
          </div>
        </Dialog>
      )}
      {lesson && (
        <LessonPreview
          student={lesson}
          token={token}
          close={() => setLesson(null)}
          refresh={() => {
            void load()
          }}
        />
      )}
      {paying && (
        <Dialog title="Record demo payment" close={() => setPaying(null)}>
          <div className="switcher">
            <p>
              Record {money(paying.amount)} for <b>{paying.student}</b>? This settles the demo
              admission fee. No money will move.
            </p>
          </div>
          <footer>
            <button className="secondary" onClick={() => setPaying(null)}>
              Cancel
            </button>
            <button className="primary" disabled={busy} onClick={payment}>
              Confirm payment
            </button>
          </footer>
        </Dialog>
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
