'use client'
import type { CSSProperties } from 'react'
import {
  ArrowUpRight,
  CreditCard,
  MapPin,
  School,
  ScrollText,
  ShieldCheck,
  Sparkles,
  UserCog,
} from 'lucide-react'

import { allowed, sectionsOf } from '@campus/workspace/layouts/navigation'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

import campus from '@campus/workspace/layouts/campus.svg'
import { catalog } from '@campus/workspace/catalog'
import { SchoolNews } from '@campus/workspace/features/notices/SchoolNews'
import './launcher.css'

// School-wide pages that used to sit in the sidebar of My apps.
const tools = [
  { page: 'Team access', icon: UserCog, hint: 'Members and app roles' },
  { page: 'School profile', icon: School, hint: 'Address on receipts and reports' },
  { page: 'Branches', icon: MapPin, hint: 'Campuses of the school' },
  { page: 'Audit log', icon: ScrollText, hint: 'Who changed what' },
  { page: 'Payments', icon: CreditCard, hint: 'Razorpay or Cashfree for fees' },
  { page: 'AI', icon: Sparkles, hint: 'Provider, key and limits' },
  { page: 'Security', icon: ShieldCheck, hint: 'Your sign-in and sessions' },
] as const

export function Launcher() {
  const { data, open } = useWorkspace()
  const { apps } = data.permissions
  const shown = tools.filter((tool) => allowed(tool.page, data.permissions))
  return (
    <div className="launcher">
      <header className="heading" style={{ '--campus': `url("${campus.src}")` } as CSSProperties}>
        <div>
          <h1>My apps</h1>
          <p>
            Welcome, {data.operator}. Choose a workspace at {data.name}.
          </p>
        </div>
      </header>
      <div className="app-grid">
        {apps.map((app) => {
          const item = catalog[app]
          const { icon: Icon, name, tone, description } = item
          const count = sectionsOf(app, data.permissions).filter((page) =>
            allowed(page, data.permissions),
          ).length
          return (
            <button
              key={app}
              className="panel app-card"
              aria-label={'Open ' + app}
              aria-description={name}
              onClick={() => open(app)}
            >
              <span className="app-line">
                <span className={'metric-icon ' + tone}>
                  <Icon size={22} />
                </span>
                <b>{app}</b>
                <ArrowUpRight size={18} />
              </span>
              <strong>{name}</strong>
              <span>
                {!count && 'limitedDescription' in item ? item.limitedDescription : description}
              </span>
              <small>
                {count
                  ? count + (count === 1 ? ' section' : ' sections')
                  : 'limitedLabel' in item
                    ? item.limitedLabel
                    : 'No sections for your role'}
              </small>
            </button>
          )
        })}
      </div>
      {!apps.length && <p className="banner">Ask your school administrator for app access.</p>}
      {shown.length > 0 && (
        <nav aria-labelledby="home-tools">
          <h2 id="home-tools">School settings</h2>
          <div className="home-tools">
            {shown.map(({ page, icon: Icon, hint }) => (
              <button
                key={page}
                className="panel home-tool"
                aria-label={page}
                aria-description={hint}
                onClick={() => open(page)}
              >
                <Icon size={17} />
                <span>
                  <b>{page}</b>
                  <small>{hint}</small>
                </span>
              </button>
            ))}
          </div>
        </nav>
      )}
      <SchoolNews />
    </div>
  )
}
