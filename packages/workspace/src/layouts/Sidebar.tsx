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
  GraduationCap,
  Handshake,
  House,
  ListChecks,
  MessagesSquare,
  PhoneCall,
  Settings,
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarDays,
  ChevronsUpDown,
  ClipboardCheck,
  Inbox,
  Landmark,
  Library,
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
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'
import { type App, type Workspace } from '@campus/contracts'
import { Tooltip } from '@campus/ui'
import { OwnAvatar } from '../features/photos/Photos'
import { day } from '../lib/format'
import { navGroups, sections, settingsPages, allowed, Page, todayOrLate } from './navigation'
import { Logo } from './Logo'

const icons: Record<
  Exclude<Page, 'Apps' | App | 'Team access' | 'Audit log' | 'AI' | 'Security' | 'Phone app'>,
  LucideIcon
> = {
  Leads: Inbox,
  'Follow-ups': CalendarCheck,
  Applications: FileText,
  Onboarding: BadgeCheck,
  Inbox: MessagesSquare,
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
  Fees: Wallet,
  'Fee billing': ReceiptText,
  Transport: Bus,
  Hostel: BedDouble,
  Notices: Megaphone,
  Notifications: BellRing,
  'Family messages': MessageCircle,
  'My classes': Presentation,
  Classwork: NotebookPen,
  Courses: Library,
  Learning: BookOpen,
  Staff: Users,
  'Staff attendance': ClipboardCheck,
  'Staff leave': CalendarDays,
  Payroll: Wallet,
  'My HR': ContactRound,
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
  const waiting = data.enquiries.filter(todayOrLate)
  const pms = data.permissions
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
      >
        <span className="school-icon">
          <Building2 size={18} />
        </span>
        <span className="info">
          <strong>{data.name}</strong>
          <small>
            {sso ? 'School workspace' : data.crm.staffOnly ? 'Staff workspace' : 'Demo workspace'}
          </small>
        </span>
        <ChevronsUpDown size={15} />
      </button>
      <nav>
        {((app ? [app] : ['Apps', ...pms.apps, ...settingsPages]) as Page[])
          .filter((x) => allowed(x, pms))
          .map((x) => {
            const Icon =
              x === 'Apps'
                ? LayoutGrid
                : x === 'Team access'
                  ? ShieldCheck
                  : x === 'Audit log'
                    ? ScrollText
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
                              : x === 'Portal'
                                ? House
                                : BriefcaseBusiness
            return (
              <button
                key={x}
                aria-current={section === x ? 'page' : undefined}
                aria-busy={pending === x || undefined}
                onClick={() => open(x)}
              >
                {pending === x ? <LoaderCircle className="spin" size={17} /> : <Icon size={17} />}
                {x}
              </button>
            )
          })}
        {section !== 'Apps' &&
          navGroups.map(({ label, pages }) => {
            const shown = pages.filter(
              (p) => (!app || sections[app].includes(p)) && allowed(p, pms),
            ) as (keyof typeof icons)[]
            if (!shown.length) return null
            const todo = data.crm.tasks.filter((t) => !t.done && t.due <= day()).length
            return (
              <div key={label ?? pages[0]}>
                {label && <small className="group">{label}</small>}
                {shown.map((p) => {
                  const loading = pending === p
                  const Icon = icons[p]
                  return (
                    <button
                      key={p}
                      aria-current={section === p ? 'page' : undefined}
                      aria-busy={loading || undefined}
                      aria-disabled={loading || undefined}
                      onClick={() => {
                        if (!loading) open(p)
                      }}
                    >
                      {loading ? <LoaderCircle className="spin" size={17} /> : <Icon size={17} />}
                      {p}
                      {p === 'Tasks' && todo > 0 && <span className="pill">{todo}</span>}
                      {p === 'Follow-ups' && waiting.length > 0 && (
                        <Tooltip label="Due or overdue">
                          <span className="pill">{waiting.length}</span>
                        </Tooltip>
                      )}
                    </button>
                  )
                })}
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
          <OwnAvatar data={data} token={token} />
          <span className="info">
            <strong>{data.operator}</strong>
            <small>{pms.schoolAdmin ? 'School administrator' : pms.profiles.join(' · ')}</small>
          </span>
        </div>
      </div>
    </aside>
  )
}
