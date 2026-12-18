'use client'
import { useEffect, useState, useRef, type ReactNode } from 'react'
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Menu,
  PanelLeft,
  RefreshCw,
  School as SchoolIcon,
  Check,
  ArrowRight,
} from 'lucide-react'
import { type School, type Workspace } from '@campus/contracts'
import { useRouter, usePathname } from 'next/navigation'
import { Button, short, Dialog } from '@campus/ui'
import { request } from '@campus/api-client'
import { day, pretty } from '@/lib/format'
import { StaffLogin } from '@/features/auth/StaffLogin'
import { Page, paths } from '@/layouts/navigation'
import { WorkspaceContext } from '@/layouts/workspace'
import { Logo } from '@/layouts/Logo'
import { Sidebar } from '@/layouts/Sidebar'

const names = { maple: 'Maple Grove School', cedar: 'Cedar Heights School' }
export function WorkspaceShell({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const section = (Object.keys(paths) as Page[]).find((p) => paths[p] === pathname) ?? 'Admissions'
  const [data, setData] = useState<Workspace>(),
    [token, setToken] = useState('')
  const [login, setLogin] = useState(false)
  const [requireLogin, setRequireLogin] = useState(false)
  const [inboxLead, setInboxLead] = useState<string>()
  const [schoolMenu, setSchoolMenu] = useState(false),
    [drawer, setDrawer] = useState(false),
    [compact, setCompact] = useState(false)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const sequence = useRef(0)
  function open(page: Page, lead?: string) {
    setInboxLead(lead)
    setDrawer(false)
    router.push(paths[page])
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
        if (data) open('Admissions')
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
        document.querySelector<HTMLInputElement>('main .search input')?.focus()
      }
    }
    window.addEventListener('keydown', onkey)
    return () => window.removeEventListener('keydown', onkey)
  }, [])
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
            <Button variant="secondary" onClick={() => load('maple')}>
              Try again
            </Button>
          </>
        ) : (
          <p>Opening school workspace…</p>
        )}
      </div>
    )
  const admin = data.crm.role === 'Admin'
  const accountMenu = () => {
    if (data.crm.staffOnly) setLogin(true)
    else setSchoolMenu(true)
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
      <Sidebar {...{ data, section, open, accountMenu, setDrawer }} />{' '}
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
          <WorkspaceContext.Provider
            key={token}
            value={{
              data,
              token,
              busy,
              refresh: () => load(),
              inboxLead,
              openInbox: (lead) => open('Inbox', lead),
            }}
          >
            {!admin && ['Students', 'Fees', 'Learning'].includes(section) ? (
              <p role="alert">School administrator access required.</p>
            ) : (
              children
            )}
          </WorkspaceContext.Provider>{' '}
        </div>
      </main>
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
    </div>
  )
}
