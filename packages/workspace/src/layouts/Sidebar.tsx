import { useLayoutEffect, useRef } from 'react'
import {
  BadgeCheck,
  LoaderCircle,
  LayoutGrid,
  ShieldCheck,
  ScrollText,
  KeyRound,
  Sparkles,
  BriefcaseBusiness,
  ChartColumn,
  ContactRound,
  CreditCard,
  ChartNoAxesColumn,
  Tags,
  GraduationCap,
  Handshake,
  House,
  ListChecks,
  MessagesSquare,
  PhoneCall,
  School,
  Settings,
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarDays,
  ChevronsUpDown,
  ClipboardCheck,
  Inbox,
  Landmark,
  LibraryBig,
  LifeBuoy,
  Truck,
  Package,
  Presentation,
  NotebookPen,
  Armchair,
  Award,
  BedDouble,
  FileText,
  Bus,
  Megaphone,
  BellRing,
  MessageCircle,
  MapPin,
  ReceiptText,
  Shirt,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'
import { type App, type Workspace } from '@campus/contracts'
import { Tooltip } from '@campus/ui'
import { OwnAvatar } from '../features/photos/Photos'
import { navGroups, sections, settingsPages, allowed, Page, pageName } from './navigation'
import { Logo } from './Logo'

const icons: Record<Exclude<Page, 'Apps' | App | (typeof settingsPages)[number]>, LucideIcon> = {
  Leads: Inbox,
  'Follow-ups': CalendarCheck,
  Applications: FileText,
  Admissions: BadgeCheck,
  Inbox: MessagesSquare,
  Support: LifeBuoy,
  Contacts: ContactRound,
  Deals: Handshake,
  Tasks: ListChecks,
  Calls: PhoneCall,
  Reports: ChartColumn,
  'CRM settings': Settings,
  Accounting: Landmark,
  Purchasing: Truck,
  Stock: Package,
  Assets: Armchair,
  Students: Users,
  Attendance: ClipboardCheck,
  Timetable: CalendarDays,
  Exams: GraduationCap,
  Certificates: Award,
  'Fee billing': ReceiptText,
  'Uniforms and books': Shirt,
  Transport: Bus,
  Hostel: BedDouble,
  Notices: Megaphone,
  Notifications: BellRing,
  'Family messages': MessageCircle,
  'My classes': Presentation,
  Classwork: NotebookPen,
  Courses: BookOpen,
  Library: LibraryBig,
  Staff: Users,
  'Staff attendance': ClipboardCheck,
  'Staff leave': CalendarDays,
  Payroll: Wallet,
  'Staff reports': ChartColumn,
  'My HR': ContactRound,
  Schools: School,
  Plans: Tags,
  Invoices: ReceiptText,
  Team: Users,
  Activity: ScrollText,
  'Portal settings': Settings,
}
export function Sidebar({
  app,
  data,
  token,
  section,
  pending,
  open,
  accountMenu,
  setDrawer,
  sso,
}: {
  app?: App
  data: Workspace
  token: string
  section: Page
  pending?: Page
  open: (page: Page) => void
  accountMenu: () => void
  setDrawer: (v: boolean) => void
  sso: boolean
}) {
  const { waiting } = data
  const pms = data.permissions
  const active = pending ?? section
  const highlight = useRef<HTMLSpanElement>(null)
  const previous = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const marker = highlight.current
    const from = previous.current
    const to = marker?.parentElement
    previous.current = to ?? null
    if (!marker || !to || !from?.isConnected || from === to) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    marker.animate(
      [{ transform: `translateY(${from.offsetTop - to.offsetTop}px)` }, { transform: 'none' }],
      { duration: 190, easing: 'cubic-bezier(.22,.75,.25,1)' },
    )
  }, [active])
  // A page far down the list keeps its highlight in sight when it opens from a link.
  useLayoutEffect(() => {
    const item = highlight.current?.parentElement
    const menu = item?.closest('aside')
    if (!item || !menu) return
    const [row, frame] = [item.getBoundingClientRect(), menu.getBoundingClientRect()]
    if (row.top < frame.top || row.bottom > frame.bottom)
      menu.scrollTop += row.top - frame.top - (frame.height - row.height) / 2
  }, [active])
  const marker = <span className="nav-highlight" ref={highlight} aria-hidden />
  const workspace = pms.platform
    ? 'Owner portal'
    : !sso && data.crm.staffOnly
      ? 'Staff workspace'
      : 'School workspace'
  return (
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
      <button
        className="school-picker"
        onClick={accountMenu}
        aria-label={sso ? 'Your account' : 'Switch schools'}
        title={`${data.name} · ${workspace}`}
      >
        <Building2 size={18} />
        <span className="info">
          <strong>{data.name}</strong>
        </span>
        {/* With single sign-on this opens the account menu; there is no school to switch to. */}
        {!sso && <ChevronsUpDown size={15} />}
      </button>
      <nav aria-label="Workspace">
        {((app ? [app] : ['Apps', ...pms.apps, ...settingsPages]) as Page[])
          .filter((x) => allowed(x, pms))
          .map((x) => {
            const Icon =
              x === 'Apps'
                ? LayoutGrid
                : x === 'Team access'
                  ? ShieldCheck
                  : x === 'School profile'
                    ? School
                    : x === 'Branches'
                      ? MapPin
                      : x === 'Audit log'
                        ? ScrollText
                        : x === 'Payments'
                          ? CreditCard
                          : x === 'AI'
                            ? Sparkles
                            : x === 'Security'
                              ? KeyRound
                              : x === 'CRM'
                                ? Handshake
                                : x === 'ERP'
                                  ? Building2
                                  : x === 'LMS'
                                    ? BookOpen
                                    : x === 'Platform'
                                      ? ChartNoAxesColumn
                                      : x === 'Portal'
                                        ? House
                                        : BriefcaseBusiness
            return (
              <button
                key={x}
                aria-current={active === x ? 'page' : undefined}
                aria-busy={pending === x || undefined}
                onClick={() => open(x)}
              >
                {active === x && marker}
                {pending === x ? <LoaderCircle className="spin" size={17} /> : <Icon size={17} />}
                {pageName(x)}
              </button>
            )
          })}
        {section !== 'Apps' &&
          navGroups.map(({ label, pages }) => {
            const shown = pages.filter(
              (p) => (!app || sections[app].includes(p)) && allowed(p, pms),
            ) as (keyof typeof icons)[]
            if (!shown.length) return null
            return (
              <div key={label ?? pages[0]}>
                {label && <small className="group">{label}</small>}
                {shown.map((p) => {
                  const loading = pending === p
                  const Icon = icons[p]
                  return (
                    <button
                      key={p}
                      aria-current={active === p ? 'page' : undefined}
                      aria-busy={loading || undefined}
                      aria-disabled={loading || undefined}
                      onClick={() => {
                        if (!loading) open(p)
                      }}
                    >
                      {active === p && marker}
                      {loading ? <LoaderCircle className="spin" size={17} /> : <Icon size={17} />}
                      {p}
                      {p === 'Tasks' && waiting.tasks > 0 && (
                        <Tooltip
                          label={
                            waiting.late
                              ? `${waiting.tasks} due by today, ${waiting.late} overdue`
                              : `${waiting.tasks} due today`
                          }
                        >
                          <span className={waiting.late ? 'pill overdue' : 'pill'}>
                            {waiting.late || waiting.tasks}
                          </span>
                        </Tooltip>
                      )}
                      {p === 'Inbox' && waiting.emails > 0 && (
                        <Tooltip
                          label={
                            waiting.emails === 1
                              ? '1 email nobody has opened'
                              : `${waiting.emails} emails nobody has opened`
                          }
                        >
                          <span className="pill">
                            {waiting.emails > 99 ? '99+' : waiting.emails}
                          </span>
                        </Tooltip>
                      )}
                      {p === 'Support' && waiting.support > 0 && (
                        <Tooltip
                          label={
                            (waiting.support === 1
                              ? '1 open request from a family'
                              : `${waiting.support} open requests from families`) +
                            (waiting.supportLate ? `, ${waiting.supportLate} overdue` : '')
                          }
                        >
                          <span className={waiting.supportLate ? 'pill overdue' : 'pill'}>
                            {waiting.supportLate || waiting.support}
                          </span>
                        </Tooltip>
                      )}
                      {p === 'Follow-ups' && waiting.followUps > 0 && (
                        <Tooltip label="Due or overdue">
                          <span className="pill">{waiting.followUps}</span>
                        </Tooltip>
                      )}
                    </button>
                  )
                })}
              </div>
            )
          })}
      </nav>
      <div className="profile">
        <OwnAvatar data={data} token={token} />
        <span className="info">
          <strong>{data.operator}</strong>
          <small>
            {pms.platform ?? (pms.schoolAdmin ? 'School administrator' : pms.profiles.join(' · '))}
          </small>
        </span>
      </div>
    </aside>
  )
}
