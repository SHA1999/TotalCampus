import { useCallback, useEffect, useRef, useState } from 'react'
import { Refused, request, signInUrl, whenEnded } from '@campus/api-client'
import type { AppSettings, SchoolEntry, Workspace } from '@campus/contracts'
import { WorkspaceContext } from '@campus/workspace/layouts/workspace'
import { Button, Heading, Note, TextButton } from '../screens/basics'
import { MobileApp } from '../screens/MobileApp'
import { WorkApp } from '../work/WorkApp'
import { Alone, Card, Pending, styles } from '../screens/ui'
import { allowAlerts } from '../alerts/push'
import { installed } from '../theme'
import { beginSignIn, finishSignIn, onReturn } from './device'
import { keep, readKept, type Kept } from './kept'
import { OpeningProvider, useOpening } from './Opening'
import { SchoolCode } from './SchoolCode'
import { defaultHome, readSettings, serverOf, tooOld, use, website } from './server'
import { SignIn } from './SignIn'

// Someone with a child at the school who also drives a bus needs the driver's screens.
const forFamily = ({ permissions: p }: Workspace) => p.family && !p.driver
const forWork = ({ permissions: p }: Workspace) => p.driver || p.roster || p.fees

const ended = 'Your sign-in has ended. Sign in again.'

export function Start() {
  return (
    <OpeningProvider>
      <Gate />
    </OpeningProvider>
  )
}

// Decides what opens first: the school code, the sign-in, or the school itself.
function Gate() {
  const { show, loaded } = useOpening()
  const [reading, setReading] = useState(true)
  const [ready, setReady] = useState(false)
  const [school, setSchool] = useState<SchoolEntry>()
  const [home, setHome] = useState(defaultHome)
  const [settings, setSettings] = useState<AppSettings>()
  const [open, setOpen] = useState<{ token: string; data: Workspace }>()
  const [version, setVersion] = useState(0)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const kept = useRef<Kept>({})
  const inside = useRef(false)
  const save = useCallback(async (change: Partial<Kept>) => {
    kept.current = { ...kept.current, ...change }
    await keep(kept.current)
  }, [])

  const enter = useCallback(
    async (token: string) => {
      const data = await request<Workspace>('workspace', token)
      if (token && token !== kept.current.token) await save({ token, waiting: undefined })
      setNotice('')
      if (!inside.current) show(data.name)
      inside.current = true
      setOpen({ token, data })
      setVersion((n) => n + 1)
    },
    [save, show],
  )
  const leave = useCallback(
    async (message = '') => {
      await save({ token: undefined, waiting: undefined })
      if (!installed) window.history.replaceState(null, '', window.location.pathname)
      inside.current = false
      loaded()
      setOpen(undefined)
      setNotice(message)
    },
    [save, loaded],
  )

  // Finds out how this server signs people in, then opens the school if someone is signed in.
  const connect = useCallback(async () => {
    setProblem('')
    const { school: chosen, token } = kept.current
    try {
      const found = await readSettings()
      setSettings(found)
      allowAlerts(found.alerts ?? [])
      if (!installed && found.signIn === 'keycloak') await enter('')
      else if (token && !tooOld(found.minimumVersion)) await enter(token)
    } catch (err) {
      const refused = err instanceof Refused && (err.status === 401 || err.status === 403)
      if (refused && !installed && !token)
        return window.location.assign(signInUrl('/m' + window.location.search))
      if (!refused) {
        loaded()
        return setProblem((err as Error).message)
      }
      await leave(ended)
    }
    setSchool(chosen)
    setReady(true)
  }, [enter, leave, loaded])

  useEffect(() => {
    void readKept().then((found) => {
      kept.current = found
      setReading(false)
      if (found.token) show(found.school?.name, true)
      const base = found.home ?? defaultHome
      setHome(base)
      if (!installed) return connect()
      if (!found.school) return setReady(true)
      use(serverOf(found.school, base))
      void connect()
    })
  }, [connect, show])

  // The app itself says when its first page is ready.
  const idle = ready && !(open && (forFamily(open.data) || forWork(open.data)))
  useEffect(() => {
    if (idle) loaded()
  }, [idle, loaded])

  // The phone's browser comes back here after signing in. A code works once, so it is used once.
  const arrive = useCallback(
    async (address: string) => {
      const { waiting } = kept.current
      if (!waiting || !address.includes(waiting.state)) return
      kept.current = { ...kept.current, waiting: undefined }
      const token = await finishSignIn(address, waiting)
      if (token) await enter(token)
    },
    [enter],
  )
  useEffect(() => {
    if (!installed || !ready) return
    return onReturn((address) => {
      arrive(address).catch((err: Error) => setNotice(err.message))
    })
  }, [ready, arrive])

  useEffect(() => {
    if (!open) return
    whenEnded(() => {
      if (open.token) void leave(ended)
      else window.location.assign(signInUrl('/m' + window.location.search))
    })
    return () => whenEnded(undefined)
  }, [open, leave])

  async function choose(entry: SchoolEntry) {
    // A school with its own server has its own website too.
    if (!installed && entry.server) return window.location.assign(entry.server + '/m')
    use(serverOf(entry, home))
    const found = await readSettings()
    await save({ school: entry })
    setSettings(found)
    allowAlerts(found.alerts ?? [])
    setNotice('')
    setSchool(entry)
  }
  async function begin() {
    const address = await beginSignIn(school!, save)
    if (address) await arrive(address)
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
      <Alone>
        <Pending error={problem} reload={connect} />
        {installed && (
          <TextButton
            style={{ alignSelf: 'center' }}
            onPress={() => {
              setProblem('')
              void leave().then(change)
              setReady(true)
            }}
          >
            Use another school code
          </TextButton>
        )}
      </Alone>
    )
  // Reading what the phone kept takes a moment, too short to say anything.
  if (reading) return null
  if (!ready)
    return (
      <Alone>
        <Pending error="" reload={connect} />
      </Alone>
    )
  if (installed && settings && tooOld(settings.minimumVersion))
    return (
      <Alone>
        <Card label="Update" style={styles.empty}>
          <Heading level={1}>Update the app</Heading>
          <Note style={styles.center}>
            This version is too old for your school. Install the new one from the app store.
          </Note>
        </Card>
      </Alone>
    )
  if (!open)
    return school && settings ? (
      <SignIn {...{ school, settings, notice, setNotice, begin, enter, change }} />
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
  if (!forFamily(data) && !forWork(data))
    return (
      <Alone>
        <Card label="School staff" style={styles.empty}>
          <Heading level={1}>Use the website</Heading>
          <Note style={styles.center}>
            The app is for families, teachers and bus drivers. Your work is on the CampusWeave
            website.
          </Note>
          <Button soft style={styles.wide} onPress={() => void signOut()}>
            Sign out
          </Button>
        </Card>
      </Alone>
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
      {forFamily(data) ? <MobileApp /> : <WorkApp />}
    </WorkspaceContext.Provider>
  )
}
