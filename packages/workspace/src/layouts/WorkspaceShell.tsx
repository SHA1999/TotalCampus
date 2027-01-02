'use client'
import { useEffect, useTransition, useState, useRef, useLayoutEffect, type ReactNode } from 'react'
import {
  Menu,
  PanelLeft,
  RefreshCw,
  School as SchoolIcon,
  Check,
  ChevronsUpDown,
  ArrowLeft,
  ArrowRight,
  LoaderCircle,
  Settings,
} from 'lucide-react'
import { type App, type LocalSchool, type School, type Workspace } from '@campus/contracts'
import { useRouter, usePathname } from 'next/navigation'
import { Button, Dialog, ThemeSelector, Tooltip } from '@campus/ui'
import { request, sessionEnded, signInUrl } from '@campus/api-client'
import {
  Page,
  paths,
  allowed,
  owner,
  shownApp,
  settingsPages,
  isSetting,
  tabName,
  type AppTab,
} from './navigation'
import { AppTabs } from './AppTabs'
import { WorkspaceContext } from './workspace'
import { brand, Logo } from './Logo'
import { SignInLogo } from './SignInLogo'
import { arrive, frameId, leave, type Frame } from './handoff'
import { fade, still } from './motion'
import { Sidebar } from './Sidebar'
import { usePreload } from './usePreload'
import { useFollow } from '../lib/useFollow'
import { AccountCard, OwnAvatar } from '../features/photos/Photos'
import dynamic from 'next/dynamic'
import { LoadingPanel, SavingBar } from './Loading'

const StaffLogin = dynamic(() => import('../features/auth/StaffLogin').then((m) => m.StaffLogin), {
  loading: () => <LoadingPanel />,
})

// Families apply and sign in on pages of their own. These pages skip the staff session entirely.
export function WorkspaceShell({ children, app }: { children: ReactNode; app?: App }) {
  const pathname = usePathname()
  if (/^\/(apply\/|family(\/|$))/.test(pathname ?? '') || pathname === '/signed-out')
    return <div className="public-page">{children}</div>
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
  const [sso, setSso] = useState(false),
    [account, setAccount] = useState(false),
    [signingOut, setSigningOut] = useState(false),
    [ended, setEnded] = useState(false)
  const [inboxLead, setInboxLead] = useState<string>()
  const [schoolMenu, setSchoolMenu] = useState(false),
    [schools, setSchools] = useState<LocalSchool[]>([]),
    [drawer, setDrawer] = useState(false),
    [compact, setCompact] = useState(false)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const sequence = useRef(0)
  const [version, setVersion] = useState(0)
  const [navigating, startNavigation] = useTransition()
  const [destination, setDestination] = useState<Page>()
  // Another app loads as a new document. Until it answers, the browser keeps showing this page.
  const [leaving, setLeaving] = useState<Page>()
  const pending = leaving ?? (navigating ? destination : undefined)
  // What the app before this one showed around the page, until this one has its own workspace.
  const [frame, setFrame] = useState<Frame>()
  const [face, setFace] = useState<string>()
  const signedOn = useRef(false)
  useLayoutEffect(() => {
    const last = arrive()
    if (last) {
      setFrame(last.frame)
      setFace(last.face)
      signedOn.current = last.sso
    }
    try {
      // Every app is a document of its own, so the collapsed sidebar is remembered between them.
      setCompact(localStorage.getItem('tc-sidebar') === 'icons')
    } catch {
      // The sidebar starts open when browser storage is disabled.
    }
  }, [])
  // The tabs and the sidebar already show the next app by now, so that is what it takes over.
  const shell = useRef<HTMLDivElement>(null)
  // On a narrow screen the sidebar lies over the page. The keyboard moves into it, stays there while
  // the page behind is inert, and comes back to the menu button.
  const menuButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!drawer) return
    shell.current?.querySelector<HTMLElement>('aside button')?.focus()
    const wide = window.matchMedia('(min-width: 1051px)')
    const close = () => setDrawer(false)
    wide.addEventListener('change', close)
    return () => {
      wide.removeEventListener('change', close)
      menuButton.current?.focus({ preventScroll: true })
    }
  }, [drawer])
  useLayoutEffect(() => {
    if (!leaving) return
    if (data) leave(paths[leaving], shell.current, data, sso)
    window.location.assign(paths[leaving])
  }, [leaving])
  // A page that opens fades in, and so does the panel shown while it loads. The panel does not fade
  // in again when the next app goes on with it.
  const middle = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (data && !still()) middle.current?.animate({ opacity: [0, 1] }, fade)
  }, [section, pending, !data])
  usePreload(app, section, data?.permissions)
  // Mail and requests arrive while the CRM is open, so their counts are looked up every minute.
  const mail = app === 'CRM' && data?.permissions.crmRead
  useFollow(
    false,
    async () => {
      const step = sequence.current
      const { newSenders, ...counts } = await request<
        Pick<Workspace['waiting'], 'emails' | 'support' | 'supportLate'> & { newSenders: number }
      >('crm/unread', token)
      if (sequence.current !== step) return
      setData((d) =>
        d &&
        (d.waiting.emails !== counts.emails ||
          d.waiting.support !== counts.support ||
          d.waiting.supportLate !== counts.supportLate ||
          d.crm.newSenders !== newSenders)
          ? {
              ...d,
              waiting: { ...d.waiting, ...counts },
              crm: { ...d.crm, newSenders },
            }
          : d,
      )
    },
    mail ? 60_000 : undefined,
  )
  function open(page: Page, lead?: string) {
    setInboxLead(lead)
    setDrawer(false)
    if (page === pending || (!pending && page === section)) {
      if (!pending && window.location.search) router.push(paths[page])
      return
    }
    if (leaving || owner(page) !== app) {
      setLeaving(page)
      return
    }
    setDestination(page)
    startNavigation(() => router.push(paths[page]))
  }
  async function load(which?: School, auth?: string, resume = false) {
    const step = ++sequence.current
    setError('')
    setBusy(true)
    // The lists on the page load beside the workspace, not after it.
    const here = !which && !auth
    if (here) setVersion(performance.now())
    try {
      const ticket = which
        ? (await request<{ token: string }>('demo', undefined, { school: which })).token
        : auth || token
      const payload = await request<Workspace>('workspace', ticket)
      if (sequence.current !== step) return false
      setToken(ticket)
      setData(payload)
      if (!here) setVersion(performance.now())
      if (which || (auth && !resume)) {
        setLogin(false)
        if (auth) {
          sessionStorage.setItem('tc-staff', '1')
          sessionStorage.setItem('tc-session', ticket)
        }
        sessionStorage.setItem('tc-school', payload.school)
        if (data || auth) open(standalone ?? (payload.permissions.platform ? 'Platform' : 'Apps'))
        setSchoolMenu(false)
      }
      return true
    } catch (err) {
      if (sequence.current === step) {
        if (
          !sso &&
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
  function collapse() {
    setCompact(!compact)
    try {
      localStorage.setItem('tc-sidebar', compact ? 'open' : 'icons')
    } catch {
      // The sidebar still collapses on this page.
    }
  }
  useEffect(() => {
    let keycloak = false,
      opened = false
    const signIn = () => {
      if (!keycloak) return
      // Keep an open page and its unsaved text. A page that never opened goes straight to sign-in.
      if (opened) setEnded(true)
      else window.location.assign(signInUrl(window.location.pathname + window.location.search))
    }
    // Another tab or an administrator may have ended the session while this tab was hidden.
    const check = () => {
      if (opened && document.visibilityState === 'visible')
        void request('auth/session').catch(() => undefined)
    }
    window.addEventListener(sessionEnded, signIn)
    document.addEventListener('visibilitychange', check)
    // An app opened from another one already knows how this person signed in.
    const health: Promise<{ mode: string; demo?: boolean }> = signedOn.current
      ? Promise.resolve({ mode: 'keycloak' })
      : request('health')
    health
      .then(async (r) => {
        if (r.mode === 'keycloak') {
          keycloak = true
          setSso(true)
          opened = await load()
          return
        }
        const session = sessionStorage.getItem('tc-session')
        if (session) void load(undefined, session, true)
        else if (r.mode === 'staff' || r.demo === false || sessionStorage.getItem('tc-staff'))
          setRequireLogin(true)
        else void load(sessionStorage.getItem('tc-school') ?? 'maple')
      })
      .catch(() =>
        setError('The server cannot be reached. Check your connection and refresh the page.'),
      )
    const onkey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawer(false)
        // Escape also stops the browser from opening another app.
        setLeaving(undefined)
      }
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
      window.removeEventListener(sessionEnded, signIn)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('keydown', onkey)
      window.removeEventListener('pageshow', restore)
    }
  }, [])
  // The company's team has one app, so My apps would only be a stop on the way.
  const toPlatform = !!data?.permissions.platform && section === 'Apps'
  useEffect(() => {
    if (toPlatform) window.location.replace(paths.Platform)
  }, [toPlatform])
  if (!data && requireLogin && !sso)
    return (
      <div className="loading">
        {app === 'Platform' ? <Logo /> : <SignInLogo />}
        <ThemeSelector />
        <section className="panel sign">
          <StaffLogin submit={(t) => load(undefined, t)} />
          {error && <p role="alert">{error}</p>}
        </section>
      </div>
    )
  if (!data && error)
    return (
      <div className="loading">
        <Logo />
        <ThemeSelector />
        <div role="alert">{error}</div>
        <Button variant="secondary" onClick={() => load(sso ? undefined : 'maple')}>
          Try again
        </Button>
      </div>
    )
  const view = data ?? frame
  // Someone who removes their photo sees their initials.
  const standIn = !data || data.photo ? face : undefined
  if (!view || toPlatform) return <EmptyFrame app={app} section={section} />

  // A password change returns a new token. Keep the current page.
  async function renew(next: string) {
    sessionStorage.setItem('tc-staff', '1')
    sessionStorage.setItem('tc-session', next)
    return load(undefined, next, true)
  }
  async function signOut() {
    if (sso) {
      // Stays on until the signed-out page replaces this one.
      setSigningOut(true)
      try {
        const { everywhere } = await request<{ everywhere: boolean }>('auth/oidc/logout', '', {})
        window.location.assign('/signed-out' + (everywhere ? '' : '?reason=partial'))
      } catch (err) {
        setSigningOut(false)
        setAccount(false)
        setError((err as Error).message)
      }
      return
    }
    void request('auth/logout', token, {}).catch(() => undefined)
    sessionStorage.removeItem('tc-session')
    sequence.current++
    setToken('')
    setFrame(undefined)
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
  const accountCard = data && <AccountCard data={data} token={token} refresh={() => load()} />
  const accountMenu = () => {
    if (!data) return
    if (sso) setAccount(true)
    else if (data.crm.staffOnly || sessionStorage.getItem('tc-staff')) setLogin(true)
    else {
      setSchoolMenu(true)
      request<LocalSchool[]>('demo/schools').then(setSchools, (err: Error) => setError(err.message))
    }
  }
  // My apps is a launcher: the app cards are the navigation, so it has no sidebar.
  // On the way to another app, the header and sidebar are already the next one's.
  const within = leaving ? owner(leaving) : app
  const home = !within
  // My apps and the school settings pages belong to the main shell, so they have no app sidebar.
  const settings = isSetting(pending ?? section)
  const bare = home || settings
  // Settings pages belong to no app, so no tab is marked there.
  const tab = settings
    ? undefined
    : (shownApp(pending ? owner(pending) : app, view.permissions) ?? 'Apps')
  const settingLinks = settingsPages.filter((page) => allowed(page, view.permissions))
  const settingsName = view.permissions.platform ? 'Security' : 'School settings'
  const session = data && {
    data,
    open,
    token,
    sso,
    busy,
    refresh: () => load(),
    version,
    standalone,
    renew,
    inboxLead,
    openInbox: (lead: string) => open('Inbox', lead),
    account: accountMenu,
    signOut,
  }
  const dialogs = (
    <>
      {account && (
        <Dialog title="Your account" close={() => !signingOut && setAccount(false)}>
          {accountCard}
          <div className="switcher">{security(() => setAccount(false))}</div>
          <footer>
            <Button
              disabled={signingOut}
              aria-busy={signingOut || undefined}
              onClick={() => void signOut()}
            >
              {signingOut && <LoaderCircle className="spin" size={16} aria-hidden />}
              {signingOut ? 'Signing out…' : 'Sign out'}
            </Button>
          </footer>
        </Dialog>
      )}
      {ended && (
        <Dialog title="Your session has ended" close={() => setEnded(false)}>
          <div className="switcher">
            <p>Sign in again to continue on this page. Copy any text you have not saved first.</p>
          </div>
          <footer>
            <Button asChild>
              <a href={signInUrl(window.location.pathname + window.location.search)}>
                Sign in again
              </a>
            </Button>
          </footer>
        </Dialog>
      )}
      {login && (
        <Dialog title="Sign in" close={() => setLogin(false)}>
          {accountCard}
          <StaffLogin submit={(t) => load(undefined, t)} close={() => setLogin(false)} />
          {(data?.crm.staffOnly || sessionStorage.getItem('tc-staff')) && (
            <footer>
              {security(() => setLogin(false))}
              <button className="text-action" onClick={() => void signOut()}>
                Sign out
              </button>
            </footer>
          )}
        </Dialog>
      )}
      {schoolMenu && (
        <Dialog title="Switch school" close={() => setSchoolMenu(false)}>
          {accountCard}
          <div className="switcher">
            <p>Each school has its own records.</p>
            {schools.map(({ id, name }) => (
              <button key={id} disabled={busy} onClick={() => load(id)}>
                <SchoolIcon size={20} />
                {name}
                {id === data?.school ? <Check size={18} /> : <ArrowRight size={18} />}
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
    </>
  )
  return (
    <div
      ref={shell}
      className={
        'shell ' +
        (bare ? 'bare ' : '') +
        (home ? 'home ' : '') +
        (drawer ? 'expanded ' : '') +
        (compact ? 'compact' : '')
      }
    >
      <header className="bar" inert={drawer}>
        <div className="bar-start">
          {/* Home and the school settings have no sidebar to fold or open. */}
          {!bare && (
            <Tooltip label={compact ? 'Expand sidebar' : 'Collapse sidebar'}>
              <button
                className="icon desktop"
                onClick={collapse}
                aria-label="Toggle sidebar"
                aria-expanded={!compact}
              >
                <PanelLeft size={18} />
              </button>
            </Tooltip>
          )}
          {!bare && (
            <button
              ref={menuButton}
              className="icon mobile"
              onClick={() => setDrawer(true)}
              aria-label="Open navigation"
              aria-expanded={drawer}
            >
              <Menu size={20} />
            </button>
          )}
          <Logo />
          <span className="sep" />
          {sso ? (
            // With single sign-on the account belongs to one school, so there is nothing to choose.
            <div className="school-name">
              <SchoolTile name={view.name} />
              <strong>{view.name}</strong>
            </div>
          ) : (
            <button
              className="school-name"
              onClick={accountMenu}
              aria-label={`${view.name}, switch schools`}
              aria-disabled={!data || undefined}
              title={view.name}
            >
              <SchoolTile name={view.name} />
              <strong>{view.name}</strong>
              <ChevronsUpDown size={15} />
            </button>
          )}
        </div>
        {!standalone && !view.permissions.platform && (
          <AppTabs current={tab as AppTab | undefined} permissions={view.permissions} open={open} />
        )}
        <div className="bar-end">
          <ThemeSelector />
          {!settings && settingLinks.length > 0 && (
            <Tooltip label={settingsName}>
              <button
                aria-label={settingsName}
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
              disabled={busy && !!data}
              aria-disabled={!data || undefined}
              className="icon"
            >
              <RefreshCw size={16} className={busy && data ? 'spin' : ''} />
            </button>
          </Tooltip>
          <button
            className="own-photo"
            aria-label="Your account"
            aria-disabled={!data || undefined}
            onClick={accountMenu}
          >
            <OwnAvatar data={view} token={token} face={standIn} />
          </button>
        </div>
      </header>
      {drawer && !bare && (
        <button
          className="overlay"
          onClick={() => setDrawer(false)}
          aria-label="Close navigation"
        />
      )}
      {!bare && within && (
        <Sidebar
          {...{
            app: shownApp(within, view.permissions)!,
            data: view,
            face: standIn,
            token,
            section: leaving ?? section,
            pending: leaving ? undefined : pending,
            open,
            setDrawer,
            compact,
          }}
        />
      )}
      <main ref={middle} inert={drawer}>
        {(pending || !data) && (
          <div className="content">
            <LoadingPanel label={tabName(pending ?? section)} />
          </div>
        )}
        {data && session && (
          <div className="content" hidden={!!pending} aria-busy={!!pending}>
            {error && (
              <div role="alert">
                {error}
                {!sso && <button onClick={() => setLogin(true)}>Sign in</button>}
              </div>
            )}
            {/* The company's team has no app tabs and one settings page, so it needs a way back. */}
            {settings && view.permissions.platform && !standalone && (
              <button className="text-action settings-back" onClick={() => open('Platform')}>
                <ArrowLeft size={15} aria-hidden /> Back to owner portal
              </button>
            )}
            {settings && !view.permissions.platform && (
              <nav className="tabs settings-tabs" aria-label="School settings">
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
            <WorkspaceContext.Provider key={token} value={session}>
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
        )}
      </main>
      {dialogs}
      <SavingBar />
    </div>
  )
}

// Shown until the workspace is known. An app opened from another one fills it with that one's header
// and sidebar before the first paint. See handoff.ts.
function EmptyFrame({ app, section }: { app?: App; section: Page }) {
  const bare = !app || isSetting(section)
  const html =
    `<header class="bar"><div class="bar-start"><div class="brand">${brand}</div></div></header>` +
    (bare ? '' : '<aside></aside>')
  return (
    <div
      className={'shell ' + (bare ? 'bare ' : '') + (app ? '' : 'home ')}
      suppressHydrationWarning
    >
      <div
        id={frameId}
        className="frame"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: html }}
      />
      <main>
        <div className="content">
          <LoadingPanel label={tabName(section)} />
        </div>
      </main>
    </div>
  )
}

function SchoolTile({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0])
    .join('')
  return (
    <span className="school-tile" aria-hidden>
      {initials.toUpperCase()}
    </span>
  )
}
