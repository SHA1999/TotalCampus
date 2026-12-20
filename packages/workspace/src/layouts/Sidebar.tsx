import {
  LoaderCircle,
  LayoutGrid,
  ShieldCheck,
  ScrollText,
  KeyRound,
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
} from 'lucide-react'
import { type App, type Workspace } from '@campus/contracts'
import { short, Tooltip } from '@campus/ui'
import { day } from '../lib/format'
import { pages, crmPages, sections, allowed, Page, todayOrLate } from './navigation'
import { Logo } from './Logo'

const crmIcons = [
  MessagesSquare,
  ContactRound,
  Handshake,
  ListChecks,
  PhoneCall,
  ChartColumn,
  Settings,
]
const icons = [
  Inbox,
  CalendarCheck,
  FileText,
  Users,
  ClipboardCheck,
  CalendarDays,
  GraduationCap,
  Bus,
  BedDouble,
  Megaphone,
  BellRing,
  MessageCircle,
  Award,
  Wallet,
  ReceiptText,
  Landmark,
  Truck,
  Package,
  Armchair,
  Presentation,
  NotebookPen,
  Library,
  BookOpen,
  Users,
  ClipboardCheck,
  CalendarDays,
  Wallet,
  ContactRound,
]
export function Sidebar({
  app,
  data,
  section,
  pending,
  open,
  accountMenu,
  setDrawer,
}: {
  app?: App
  data: Workspace
  section: Page
  pending?: Page
  open: (page: Page) => void
  accountMenu: () => void
  setDrawer: (v: boolean) => void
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
        {((app ? [app] : ['Apps', ...pms.apps, 'Team access', 'Audit log', 'Security']) as Page[])
          .filter((x) => allowed(x, pms))
          .map((x) => {
            const Icon =
              x === 'Apps'
                ? LayoutGrid
                : x === 'Team access'
                  ? ShieldCheck
                  : x === 'Audit log'
                    ? ScrollText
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
          ([...pages.slice(0, 3), ...crmPages, ...pages.slice(3)] as Page[]).map((p) => {
            if ((app && !sections[app].includes(p)) || !allowed(p, pms)) return null
            const loading = pending === p
            const navigation = {
              'aria-current': section === p ? ('page' as const) : undefined,
              'aria-busy': loading || undefined,
              'aria-disabled': loading || undefined,
              onClick: () => {
                if (!loading) open(p)
              },
            }
            const ci = crmPages.findIndex((c) => p === c)
            if (ci >= 0) {
              const Icon = crmIcons[ci]
              const todo = data.crm.tasks.filter((t) => !t.done && t.due <= day()).length
              return (
                <div key={p}>
                  {!ci && <small className="group">CRM</small>}
                  <button {...navigation}>
                    {loading ? <LoaderCircle className="spin" size={17} /> : <Icon size={17} />}
                    {p}
                    {p === 'Tasks' && todo > 0 && <span className="pill">{todo}</span>}
                  </button>
                </div>
              )
            }
            const i = pages.findIndex((x) => x === p)

            const Icon = icons[i]
            return (
              <div key={p}>
                {(i === 0 || p === 'Students') && (
                  <small className="group">{!i ? 'Pipeline' : 'School'}</small>
                )}
                <button {...navigation}>
                  {loading ? <LoaderCircle className="spin" size={18} /> : <Icon size={18} />}
                  {p}
                  {i === 1 && waiting.length > 0 && (
                    <Tooltip label="Due or overdue">
                      <span className="pill">{waiting.length}</span>
                    </Tooltip>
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
            <small>{pms.schoolAdmin ? 'School administrator' : pms.profiles.join(' · ')}</small>
          </span>
        </div>
      </div>
    </aside>
  )
}
