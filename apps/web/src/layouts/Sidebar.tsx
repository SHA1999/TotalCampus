import {
  ChartColumn,
  ContactRound,
  Handshake,
  ListChecks,
  MessagesSquare,
  PhoneCall,
  Settings,
  BookOpen,
  Building2,
  CalendarCheck,
  ChevronsUpDown,
  Inbox,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { type Workspace } from '@campus/contracts'
import { short } from '@campus/ui'
import { day } from '@/lib/format'
import { pages, crmPages, Page, todayOrLate } from '@/layouts/navigation'
import { Logo } from '@/layouts/Logo'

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
export function Sidebar({
  data,
  section,
  open,
  accountMenu,
  setDrawer,
}: {
  data: Workspace
  section: Page
  open: (page: Page) => void
  accountMenu: () => void
  setDrawer: (v: boolean) => void
}) {
  const waiting = data.enquiries.filter(todayOrLate)
  const admin = data.crm.role === 'Admin'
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
  )
}
