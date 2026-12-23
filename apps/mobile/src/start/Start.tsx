import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Refused, request, sessionEnded, signInUrl } from '@campus/api-client'
import type { AppSettings, SchoolEntry, Workspace } from '@campus/contracts'
import { WorkspaceContext } from '@campus/workspace/layouts/workspace'
import { MobileApp } from '../screens/MobileApp'
import { Pending } from '../screens/ui'
import { finishSignIn, onReturn, showBars, watchBack } from './device'
import { keep, readKept, type Kept } from './kept'
import { SchoolCode } from './SchoolCode'
import { installed, readSettings, serverOf, tooOld, use, website } from './server'
import { SignIn } from './SignIn'

const defaultHome = import.meta.env.HOME_SERVER
const ended = 'Your sign-in has ended. Sign in again.'

// Decides what opens first: the school code, the sign-in, or the school itself.
export function Start() {
  const [ready, setReady] = useState(false)
  const [school, setSchool] = useState<SchoolEntry>()
  const [home, setHome] = useState(defaultHome)
  const [settings, setSettings] = useState<AppSettings>()
  const [open, setOpen] = useState<{ token: string; data: Workspace }>()
  const [version, setVersion] = useState(0)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const kept = useRef<Kept>({})
  const save = useCallback(async (change: Partial<Kept>) => {
    kept.current = { ...kept.current, ...change }
    await keep(kept.current)
  }, [])

  const enter = useCallback(
    async (token: string) => {
      const data = await request<Workspace>('workspace', token)
      if (token && token !== kept.current.token) await save({ token, waiting: undefined })
      setNotice('')
      setOpen({ token, data })
      setVersion((n) => n + 1)
    },
    [save],
  )
  const leave = useCallback(
    async (message = '') => {
      await save({ token: undefined, waiting: undefined })
      window.history.replaceState({ depth: 0 }, '', window.location.pathname)
      setOpen(undefined)
      setNotice(message)
    },
    [save],
  )

  // Finds out how this server signs people in, then opens the school if someone is signed in.
  const connect = useCallback(async () => {
    setProblem('')
    const { school: chosen, token } = kept.current
    try {
      const found = await readSettings()
      setSettings(found)
      if (!installed && found.signIn === 'keycloak') await enter('')
      else if (token && !tooOld(found.minimumVersion)) await enter(token)
    } catch (err) {
      const refused = err instanceof Refused && (err.status === 401 || err.status === 403)
      if (refused && !installed && !token)
        return window.location.assign(signInUrl('/m' + window.location.search))
      if (!refused) return setProblem((err as Error).message)
      await leave(ended)
    }
    setSchool(chosen)
    setReady(true)
  }, [enter, leave])

  useEffect(() => {
    void readKept().then((found) => {
      kept.current = found
      const base = found.home ?? defaultHome
      setHome(base)
      if (!installed) return connect()
      if (!found.school) return setReady(true)
      use(serverOf(found.school, base))
      void connect()
    })
    if (!installed) return
    showBars()
    return watchBack()
  }, [connect])

  // The phone's browser comes back here after signing in.
  useEffect(() => {
    if (!installed || !ready) return
    return onReturn((address) => {
      finishSignIn(address, kept.current.waiting)
        .then((token) => (token ? enter(token) : undefined))
        .catch((err: Error) => setNotice(err.message))
    })
  }, [ready, enter])

  useEffect(() => {
    if (!open) return
    const over = () => {
      if (open.token) void leave(ended)
      else window.location.assign(signInUrl('/m' + window.location.search))
    }
    window.addEventListener(sessionEnded, over)
    return () => window.removeEventListener(sessionEnded, over)
  }, [open, leave])

  async function choose(entry: SchoolEntry) {
    // A school with its own server has its own website too.
    if (!installed && entry.server) return window.location.assign(entry.server + '/m')
    use(serverOf(entry, home))
    const found = await readSettings()
    await save({ school: entry })
    setSettings(found)
    setNotice('')
    setSchool(entry)
  }
  async function change() {
    await save({ school: undefined, waiting: undefined })
    setNotice('')
    setSchool(undefined)
  }
  async function signOut() {
    if (!open) return
    const { token } = open
    if (!token) {
      const { everywhere } = await request<{ everywhere: boolean }>('auth/oidc/logout', '', {})
      return window.location.assign('/signed-out' + (everywhere ? '' : '?reason=partial'))
    }
    // The phone forgets the sign-in at once, also without a connection.
    void request(installed ? 'auth/app/logout' : 'auth/logout', token, {}).catch(() => undefined)
    await leave()
  }

  if (problem)
    return (
      <Frame>
        <Pending error={problem} reload={connect} />
        {installed && (
          <button
            className="m-link"
            onClick={() => {
              setProblem('')
              void leave().then(change)
              setReady(true)
            }}
          >
            Use another school code
          </button>
        )}
      </Frame>
    )
  if (!ready)
    return (
      <Frame>
        <Pending error="" reload={connect} />
      </Frame>
    )
  if (installed && settings && tooOld(settings.minimumVersion))
    return (
      <Frame>
        <section className="m-card m-empty">
          <h1>Update the app</h1>
          <p>This version is too old for your school. Install the new one from the app store.</p>
        </section>
      </Frame>
    )
  if (!open)
    return school && settings ? (
      <SignIn {...{ school, settings, notice, setNotice, save, enter, change }} />
    ) : (
      <SchoolCode
        home={home}
        choose={choose}
        setHome={(address) => {
          setHome(address)
          void save({ home: address })
        }}
      />
    )
  const { data, token } = open
  if (!data.permissions.family)
    return (
      <Frame>
        <section className="m-card m-empty">
          <h1>For students and parents</h1>
          <p>Your account is for school staff. Use the CampusWeave website instead.</p>
          <button className="m-button soft" onClick={() => void signOut()}>
            Sign out
          </button>
        </section>
      </Frame>
    )
  const refresh = () =>
    enter(token).then(
      () => true,
      () => false,
    )
  return (
    <WorkspaceContext.Provider
      key={token}
      value={{
        data,
        token,
        sso: settings?.signIn === 'keycloak',
        refresh,
        version,
        busy: false,
        renew: (next) =>
          enter(next).then(
            () => true,
            () => false,
          ),
        account: () => website('/access/security'),
        signOut,
        // The phone app has none of the staff pages.
        open: () => undefined,
        openInbox: () => undefined,
      }}
    >
      <MobileApp />
    </WorkspaceContext.Provider>
  )
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="m-app">
      <div className="m-start">{children}</div>
    </div>
  )
}
