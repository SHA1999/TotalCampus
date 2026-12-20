'use client'
import { useEffect, useTransition, useState, useRef, type ReactNode } from 'react'
import {
  CalendarDays,
  LayoutGrid,
  ChevronDown,
  ChevronRight,
  Menu,
  PanelLeft,
  RefreshCw,
  School as SchoolIcon,
  Check,
  ArrowRight,
  Settings,
} from 'lucide-react'
import { type App, type School, type Workspace } from '@campus/contracts'
import { useRouter, usePathname } from 'next/navigation'
import { Button, short, Dialog, ThemeSelector, Tooltip } from '@campus/ui'
import { request } from '@campus/api-client'
import { day, pretty } from '../lib/format'
import { Page, paths, allowed, owner, settingsPages, isSetting } from './navigation'
import { WorkspaceContext } from './workspace'
import { Logo } from './Logo'
import { Sidebar } from './Sidebar'
import dynamic from 'next/dynamic'
import { LoadingPanel } from './Loading'

const StaffLogin = dynamic(() => import('../features/auth/StaffLogin').then((m) => m.StaffLogin), {
  loading: () => <LoadingPanel />,
})

const names = { maple: 'Maple Grove School', cedar: 'Cedar Heights School' }
// Families apply without signing in. Their pages skip the staff session entirely.
export function WorkspaceShell({ children, app }: { children: ReactNode; app?: App }) {
  const pathname = usePathname()
  if (pathname?.startsWith('/apply/')) return <div className="public-page">{children}</div>
  return <StaffShell app={app}>{children}</StaffShell>
}
function StaffShell({ children, app }: { children: ReactNode; app?: App }) {
  const router = useRouter()
  const pathname = usePathname()
  const section = (Object.keys(paths) as Page[]).find((p) => paths[p] === pathname) ?? 'Apps'
  // The same product build can be opened directly or through the shell origin.
  const standalone =
    app &&
    typeof window !== 'undefined' &&
    window.location.port === process.env.NEXT_PUBLIC_PRODUCT_PORT
      ? app
      : undefined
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
  const [navigating, startNavigation] = useTransition()
  const [destination, setDestination] = useState<Page>()
  const pending = navigating ? destination : undefined
  function open(page: Page, lead?: string) {
    setInboxLead(lead)
    setDrawer(false)
    if (page === pending || (!pending && page === section)) {
      if (!pending && window.location.search) router.push(paths[page])
      return
    }
    if (owner(page) !== app) {
      window.location.assign(paths[page])
      return
    }
    setDestination(page)
    startNavigation(() => router.push(paths[page]))
  }
  async function load(which?: School, auth?: string, resume = false) {
    const step = ++sequence.current
    setError('')
    setBusy(true)
    try {
      const ticket = which
        ? (await request<{ token: string }>('demo', undefined, { school: which })).token
        : auth || token
      const payload = await request<Workspace>('workspace', ticket)
      if (sequence.current !== step) return false
      setToken(ticket)
      if (standalone === 'ERP') payload.students.forEach((student) => delete student.enquiryId)
      setData(payload)
      if (which || (auth && !resume)) {
        setLogin(false)
        if (auth) {
          sessionStorage.setItem('tc-staff', '1')
          sessionStorage.setItem('tc-session', ticket)
        }
        sessionStorage.setItem('tc-school', payload.school)
        if (data || auth) open(standalone ?? 'Apps')
        setSchoolMenu(false)
      }
      return true
    } catch (err) {
      if (sequence.current === step) {
        if (
          (!auth || resume) &&
          !which &&
          /membership is inactive|renew your session/.test((err as Error).message)
        ) {
          sessionStorage.removeItem('tc-session')
          setData(undefined)
          setToken('')
          setRequireLogin(true)
        }
        setError((err as Error).message)
        if ((err as Error).message.includes('sign-in required')) setRequireLogin(true)
      }
      return false
    } finally {
      if (sequence.current === step) setBusy(false)
    }
  }
  useEffect(() => {
    request<{ mode: string; demo?: boolean }>('health')
      .then((r) => {
        const session = sessionStorage.getItem('tc-session')
        if (session) void load(undefined, session, true)
        else if (r.mode === 'staff' || r.demo === false || sessionStorage.getItem('tc-staff'))
          setRequireLogin(true)
        else void load(sessionStorage.getItem('tc-school') === 'cedar' ? 'cedar' : 'maple')
      })
      .catch(() => setError('The demo API is unavailable.'))
    const onkey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawer(false)
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key === 'k' &&
        !document.querySelector('[role=dialog], [role=alertdialog], [role=listbox]')
      ) {
        e.preventDefault()
        document.querySelector<HTMLInputElement>('main .search input')?.focus()
      }
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload()
    }
    window.addEventListener('pageshow', restore)
    window.addEventListener('keydown', onkey)
    return () => {
      window.removeEventListener('keydown', onkey)
      window.removeEventListener('pageshow', restore)
    }
  }, [])
  if (!data && requireLogin)
    return (
      <div className="loading">
        <Logo />
        <ThemeSelector />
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
            <ThemeSelector />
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

  // A password change returns a new token. Keep the current page.
  async function renew(next: string) {
    sessionStorage.setItem('tc-staff', '1')
    sessionStorage.setItem('tc-session', next)
    return load(undefined, next, true)
  }
  function signOut() {
    void request('auth/logout', token, {}).catch(() => undefined)
    sessionStorage.removeItem('tc-session')
    sequence.current++
    setToken('')
    setLogin(false)
    setData(undefined)
    setRequireLogin(true)
    setError('')
  }
  const security = (close: () => void) => (
    <button
      className="text-action"
      onClick={() => {
        close()
        open('Security')
      }}
    >
      Security and sessions
    </button>
  )
  const accountMenu = () => {
    if (data.crm.staffOnly || sessionStorage.getItem('tc-staff')) setLogin(true)
    else setSchoolMenu(true)
  }
  // My apps is a launcher: the app cards are the navigation, so it has no sidebar.
  const home = !app
  // My apps and the school settings pages belong to the main shell, so they have no app sidebar.
  const settings = isSetting(pending ?? section)
  const bare = home || settings
  const schoolLabel = bare ? 'Switch schools' : undefined
  const settingLinks = settingsPages.filter((page) => allowed(page, data.permissions))
  return (
    <div
      className={
        'shell ' +
        (bare ? 'bare ' : '') +
        (home ? 'home ' : '') +
        (drawer ? 'expanded ' : '') +
        (compact ? 'compact' : '')
      }
    >
      {drawer && !bare && (
        <button
          className="overlay"
          onClick={() => setDrawer(false)}
          aria-label="Close navigation"
        />
      )}
      {!bare && <Sidebar {...{ app, data, section, pending, open, accountMenu, setDrawer }} />}
      <main>
        <div className="bar">
          {bare ? (
            <Logo />
          ) : (
            <>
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
            </>
          )}
          {app && !standalone && (
            <Tooltip label="Back to apps">
              <button className="icon" aria-label="Apps" onClick={() => open('Apps')}>
                <LayoutGrid size={18} />
              </button>
            </Tooltip>
          )}
          <span className="sep" />
          <button className="crumb" onClick={accountMenu} aria-label={schoolLabel}>
            {data.name}
            <ChevronDown size={13} />
          </button>
          {!home && (
            <>
              <ChevronRight className="crumb-arrow" size={14} />
              <span>{pending ?? section}</span>
            </>
          )}
          <div className="bar-end">
            <button className="mobile-school" onClick={accountMenu} aria-label={schoolLabel}>
              {data.name.split(' ')[0]} · {data.crm.staffOnly ? 'Staff' : 'Demo'}
            </button>
            <span className="date">
              <CalendarDays size={16} />
              {pretty(day(), true)}
            </span>
            <ThemeSelector />
            {!settings && settingLinks.length > 0 && (
              <Tooltip label="School settings">
                <button
                  aria-label="School settings"
                  className="icon"
                  onClick={() => open(settingLinks[0])}
                >
                  <Settings size={16} />
                </button>
              </Tooltip>
            )}
            <Tooltip label="Refresh data">
              <button
                aria-label="Refresh data"

                onClick={() => load()}
                disabled={busy}
                className="icon"
              >
                <RefreshCw size={16} className={busy ? 'spin' : ''} />
              </button>
            </Tooltip>
            <button className="avatar tone0" aria-label="Change demo school" onClick={accountMenu}>
              {short(data.operator)}
            </button>
          </div>
        </div>
        {pending && (
          <div className="content">
            <LoadingPanel label={pending} />
          </div>
        )}
        <div className="content" hidden={!!pending} aria-busy={!!pending}>
          {error && (
            <div role="alert">
              {error}
              <button onClick={() => setLogin(true)}>Sign in</button>
            </div>
          )}
          {settings && (
            <nav className="settings-tabs" aria-label="School settings">
              {settingLinks.map((page) => (
                <button
                  key={page}
                  aria-current={(pending ?? section) === page ? 'page' : undefined}
                  onClick={() => open(page)}
                >
                  {page}
                </button>
              ))}
            </nav>
          )}
          <WorkspaceContext.Provider
            key={token}
            value={{
              data,
              open,
              token,
              busy,
              refresh: () => load(),
              renew,
              inboxLead,
              openInbox: (lead) => open('Inbox', lead),
            }}
          >
            {!allowed(section, data.permissions) ? (
              <div className="empty">
                <p role="alert">You don’t have access to this page at {data.name}.</p>
                {standalone ? (
                  <Button onClick={accountMenu}>Switch account</Button>
                ) : (
                  <Button onClick={() => open('Apps')}>Back to apps</Button>
                )}
              </div>
            ) : (
              children
            )}
          </WorkspaceContext.Provider>{' '}
        </div>
      </main>
      {login && (
        <Dialog title="Sign in" close={() => setLogin(false)}>
          <StaffLogin submit={(t) => load(undefined, t)} close={() => setLogin(false)} />
          {(data.crm.staffOnly || sessionStorage.getItem('tc-staff')) && (
            <footer>
              {security(() => setLogin(false))}
              <button className="text-action" onClick={signOut}>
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
              Sign in with a username
              <ArrowRight size={18} />
            </button>
            {security(() => setSchoolMenu(false))}
          </div>
        </Dialog>
      )}
    </div>
  )
}
