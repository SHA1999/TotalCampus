import { useLayoutEffect, useRef } from 'react'
import {
  BadgeCheck,
  LoaderCircle,
  LayoutDashboard,
  ScrollText,
  ChartColumn,
  ContactRound,
  Tags,
  GraduationCap,
  Handshake,
  ListChecks,
  MessagesSquare,
  PhoneCall,
  School,
  Settings,
  BookOpen,
  CalendarCheck,
  CalendarDays,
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
  ReceiptText,
  Rocket,
  Shirt,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'
import { type App, type Workspace } from '@campus/contracts'
import { Tooltip } from '@campus/ui'
import { OwnAvatar } from '../features/photos/Photos'
import { groupsOf, pageLabel, sectionsOf, settingsPages, allowed, Page } from './navigation'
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
  Deployments: Rocket,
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
  setDrawer,
  compact,
}: {
  app: App
  data: Workspace
  token: string
  section: Page
  pending?: Page
  open: (page: Page) => void
  setDrawer: (v: boolean) => void
  compact: boolean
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
  const counts: Partial<Record<Page, { count: number | string; label: string; late?: boolean }>> = {
    Tasks: {
      count: waiting.late || waiting.tasks,
      late: !!waiting.late,
      label: waiting.late
        ? `${waiting.tasks} due by today, ${waiting.late} overdue`
        : `${waiting.tasks} due today`,
    },
    Inbox: {
      count: waiting.emails > 99 ? '99+' : waiting.emails,
      label:
        waiting.emails === 1
          ? '1 email nobody has opened'
          : `${waiting.emails} emails nobody has opened`,
    },
    Support: {
      count: waiting.supportLate || waiting.support,
      late: !!waiting.supportLate,
      label:
        (waiting.support === 1
          ? '1 open request from a family'
          : `${waiting.support} open requests from families`) +
        (waiting.supportLate ? `, ${waiting.supportLate} overdue` : ''),
    },
    'Follow-ups': { count: waiting.followUps, label: 'Due or overdue' },
  }
  const item = (page: Page, Icon: LucideIcon, name: string = page) => {
    const loading = pending === page
    const count = counts[page]?.count ? counts[page] : undefined
    const pill = count && (
      <span className={count.late ? 'pill overdue' : 'pill'}>{count.count}</span>
    )
    const button = (
      <button
        key={page}
        aria-current={active === page ? 'page' : undefined}
        aria-busy={loading || undefined}
        aria-disabled={loading || undefined}
        onClick={() => {
          if (!loading) open(page)
        }}
      >
        {active === page && <span className="nav-highlight" ref={highlight} aria-hidden />}
        {loading ? <LoaderCircle className="spin" size={17} /> : <Icon size={17} />}
        <span className="nav-name">{name}</span>
        {pill && (compact ? pill : <Tooltip label={count.label}>{pill}</Tooltip>)}
      </button>
    )
    // Collapsed, the sidebar shows only icons, so each one says its name beside the pointer.
    return compact ? (
      <Tooltip key={page} side="right" label={count ? `${name}: ${count.label}` : name}>
        {button}
      </Tooltip>
    ) : (
      button
    )
  }
  return (
    <aside>
      <div className="logo-row mobile">
        <Logo />
        <button className="icon" onClick={() => setDrawer(false)} aria-label="Hide navigation">
          <X />
        </button>
      </div>
      <nav aria-label="Workspace">
        {/* The family portal has an Overview of its own inside the page. */}
        {allowed(app, pms) && item(app, LayoutDashboard, app === 'Portal' ? app : 'Overview')}
        {section !== 'Apps' &&
          groupsOf(pms).map(({ label, pages }) => {
            const shown = pages.filter(
              (p) => sectionsOf(app, pms).includes(p) && allowed(p, pms),
            ) as (keyof typeof icons)[]
            if (!shown.length) return null
            return (
              <div key={label ?? pages[0]}>
                {label && <small className="group">{label}</small>}
                {shown.map((p) => item(p, icons[p], pageLabel(p, pms)))}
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
