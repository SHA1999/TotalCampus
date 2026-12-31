import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler } from 'react-native'
import { Refused, request, signInUrl, whenEnded } from '@campus/api-client'
import type { AppSettings, PhoneTap, SchoolEntry, Workspace } from '@campus/contracts'
import { WorkspaceContext } from '@campus/workspace/layouts/workspace'
import { Button, Heading, Note, TextButton } from '../screens/basics'
import { MobileApp } from '../screens/MobileApp'
import { WorkApp } from '../work/WorkApp'
import { Alone, Card, Pending, styles } from '../screens/ui'
import { allowAlerts, onTap } from '../alerts/push'
import { installed } from '../theme'
import { beginSignIn, finishSignIn, onReturn, type ShowSignIn } from './device'
import { forgetToken, keep, readKept, schoolAt, type Kept, type KeptSchool } from './kept'
import { OpeningProvider, useOpening } from './Opening'
import { SchoolCode } from './SchoolCode'
import { SchoolsContext, type Schools } from './schools'
import {
  defaultHome,
  homeOf,
  readSettings,
  serverNow,
  serverOf,
  tooOld,
  use,
  website,
} from './server'
import { SignIn } from './SignIn'

// A server from before this choice does not say what it runs.
const forFamily = ({ permissions: p }: Workspace) =>
  p.family && (p.installed ?? ['Portal']).some((app) => app === 'Portal' || app === 'LMS')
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
  const [work, setWork] = useState<boolean>()
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const [adding, setAdding] = useState(false)
  const [tap, setTap] = useState<PhoneTap>()
  const kept = useRef<Kept>({ schools: [] })
  const inside = useRef(false)
  // Grows when another school is opened, so a late answer of the one before is not shown.
  const visit = useRef(0)
  const save = useCallback(async (change: Partial<Kept>) => {
    kept.current = { ...kept.current, ...change }
    await keep(kept.current)
  }, [])
  // Changes what the phone knows about the open school.
  const saveSchool = useCallback(
    (change: Partial<KeptSchool>, rest: Partial<Kept> = {}) => {
      const { schools, at } = kept.current
      return save({
        ...rest,
        schools: schools.map((x) => (x.code === at ? { ...x, ...change } : x)),
        ...(!schoolAt(kept.current) && 'token' in change && { token: change.token }),
      })
    },
    [save],
  )

  const enter = useCallback(
    async (token: string) => {
      const mine = visit.current
      const data = await request<Workspace>('workspace', token)
      if (mine !== visit.current) return
      const now = schoolAt(kept.current)
      if (token && (token !== (now ?? kept.current).token || now?.id !== data.school))
        await saveSchool({ token, id: data.school }, { waiting: undefined })
      setNotice('')
      if (!inside.current) show(data.name)
      inside.current = true
      setWork(now?.work)
      setOpen({ token, data })
      setVersion((n) => n + 1)
    },
    [saveSchool, show],
  )
  const leave = useCallback(
    async (message = '') => {
      await saveSchool({ token: undefined }, { waiting: undefined })
      if (!installed) window.history.replaceState(null, '', window.location.pathname)
      inside.current = false
      loaded()
      setOpen(undefined)
      setNotice(message)
    },
    [saveSchool, loaded],
  )

  // Finds out how this server signs people in, then opens the school if someone is signed in.
  const connect = useCallback(async () => {
    setProblem('')
    const mine = visit.current
    const chosen = schoolAt(kept.current)
    const { token } = chosen ?? kept.current
    try {
      const found = await readSettings()
      if (mine !== visit.current) return
      setSettings(found)
      allowAlerts(found.alerts ?? [])
      if (!installed && found.signIn === 'keycloak') await enter('')
      else if (token && !tooOld(found.minimumVersion)) await enter(token)
    } catch (err) {
      if (mine !== visit.current) return
      const refused = err instanceof Refused && (err.status === 401 || err.status === 403)
      if (refused && !installed && !token)
        return window.location.assign(signInUrl('/m' + window.location.search))
      if (!refused) {
        loaded()
        return setProblem((err as Error).message)
      }
      await leave(ended)
    }
    if (mine !== visit.current) return
    setSchool(chosen)
    setReady(true)
  }, [enter, leave, loaded])

  // Opens one of the schools on this phone, signed in or not.
  const openSchool = useCallback(
    async (code: string) => {
      const entry = kept.current.schools.find((x) => x.code === code)
      if (!entry) return
      visit.current++
      use(serverOf(entry, homeOf(kept.current.home)), entry.token)
      if (!installed) window.history.replaceState(null, '', window.location.pathname)
      inside.current = false
      setAdding(false)
      setOpen(undefined)
      setReady(false)
      setNotice('')
      if (entry.token) show(entry.name, true)
      await save({ at: code, waiting: undefined })
      await connect()
    },
    [connect, save, show],
  )

  useEffect(() => {
    void readKept().then((found) => {
      kept.current = found
      setReading(false)
      const chosen = schoolAt(found)
      if (chosen?.token ?? found.token) show(chosen?.name, true)
      const base = homeOf(found.home)
      setHome(base)
      if (!installed) return connect()
      if (!chosen) return setReady(true)
      use(serverOf(chosen, base), chosen.token)
      void connect()
    })
  }, [connect, show])

  const mixed = !!open && forFamily(open.data) && forWork(open.data)
  // A driver first needs the bus. Everyone else first sees their children.
  const working = !!open && (mixed ? (work ?? open.data.permissions.driver) : forWork(open.data))
  // The app itself says when its first page is ready.
  const idle = ready && !(open && !adding && (forFamily(open.data) || forWork(open.data)))
  useEffect(() => {
    if (idle) loaded()
  }, [idle, loaded])

  // A new sign-in belongs to the server that is in use now.
  const enterNew = useCallback(
    (token: string) => {
      use(serverNow(), token)
      return enter(token)
    },
    [enter],
  )
  // The phone's browser comes back here after signing in. A code works once, so it is used once.
  const arrive = useCallback(
    async (address: string) => {
      const { waiting } = kept.current
      if (!waiting || !address.includes(waiting.state)) return
      kept.current = { ...kept.current, waiting: undefined }
      const token = await finishSignIn(address, waiting)
      if (token) await enterNew(token)
    },
    [enterNew],
  )
  useEffect(() => {
    if (!installed || !ready) return
    return onReturn((address) => {
      arrive(address).catch((err: Error) => setNotice(err.message))
    })
  }, [ready, arrive])

  useEffect(() => {
    if (!open) return
    whenEnded((token = '') => {
      // The last request of a school that is no longer open says nothing about this one.
      if (token !== open.token) return
      if (open.token) void leave(ended)
      else window.location.assign(signInUrl('/m' + window.location.search))
    })
    return () => whenEnded(undefined)
  }, [open, leave])

  // A tapped alert first brings its own school, and the side with the children.
  useEffect(() => onTap(setTap), [])
  const chooseSide = useCallback(
    (next: boolean) => {
      setWork(next)
      void saveSchool({ work: next })
    },
    [saveSchool],
  )
  useEffect(() => {
    if (!tap || !open) return
    if (tap.school === open.data.school) {
      setAdding(false)
      if (working && mixed) chooseSide(false)
      return
    }
    const other = kept.current.schools.find((x) => x.id === tap.school && x.token)
    if (other) void openSchool(other.code)
    // The alert may be from a school that has left this phone.
    else setTap(undefined)
  }, [tap, open, working, mixed, chooseSide, openSchool])
  const taken = useCallback(() => setTap(undefined), [])

  async function choose(entry: SchoolEntry) {
    // A school with its own server has its own website too.
    if (!installed && entry.server) return window.location.assign(entry.server + '/m')
    const { schools } = kept.current
    const known = schools.some((x) => x.code === entry.code)
    if (!known) await save({ schools: [...schools, entry] })
    await openSchool(entry.code)
  }
  // Takes a school off this phone.
  async function forget(code: string) {
    await forgetToken(code)
    const { schools } = kept.current
    await save({ schools: schools.filter((x) => x.code !== code) })
  }
  async function begin(show?: ShowSignIn) {
    const address = await beginSignIn(school!, save, show)
    if (address) await arrive(address)
  }
  async function change() {
    if (school) await forget(school.code)
    await save({ at: undefined, waiting: undefined })
    setNotice('')
    setSchool(undefined)
  }
  // Finding a school asks the directory, which can be another server than the one that was open.
  const stopAdding = useCallback(() => {
    const back = schoolAt(kept.current)
    if (back) use(serverOf(back, homeOf(kept.current.home)), back.token)
    setAdding(false)
  }, [])
  useEffect(() => {
    if (!adding) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      stopAdding()
      return true
    })
    return () => back.remove()
  }, [adding, stopAdding])
  async function signOut() {
    if (!open) return
    const { token } = open
    if (!token) {
      const { everywhere } = await request<{ everywhere: boolean }>('auth/oidc/logout', '', {})
      return window.location.assign('/signed-out' + (everywhere ? '' : '?reason=partial'))
    }
    // The phone forgets the sign-in at once, also without a connection.
    void request(installed ? 'auth/app/logout' : 'auth/logout', token, {}).catch(() => undefined)
    // With another school on the phone, that one opens.
    const next = kept.current.schools.find((x) => x.token && x.token !== token)
    if (!next || !school) return leave()
    await forget(school.code)
    await openSchool(next.code)
  }
  const schools: Schools = {
    list: kept.current.schools.map((x) => ({
      code: x.code,
      name: x.name,
      open: !!open && x.code === kept.current.at,
      signedIn: !!x.token,
    })),
    open: (code) => void openSchool(code),
    // In a browser with Keycloak one sign-in is for the whole website.
    add: installed || settings?.signIn === 'local' ? () => setAdding(true) : undefined,
    sides: mixed ? { work: working, choose: chooseSide } : undefined,
    tap,
    taken,
  }
  const others = kept.current.schools.filter((x) => x.token && x.code !== school?.code)

  if (problem)
    return (
      <Alone>
        <Pending error={problem} reload={connect} />
        {installed && (
          <TextButton
            style={{ alignSelf: 'center' }}
            onPress={() => {
              setProblem('')
              setSchool(undefined)
              setReady(true)
              void forget(kept.current.at ?? '').then(() =>
                save({ at: undefined, waiting: undefined }),
              )
            }}
          >
            Use another school code
          </TextButton>
        )}
        {kept.current.schools
          .filter((x) => x.token && x.code !== kept.current.at)
          .map((x) => (
            <TextButton
              key={x.code}
              style={{ alignSelf: 'center' }}
              onPress={() => void openSchool(x.code)}
            >
              {'Open ' + x.name}
            </TextButton>
          ))}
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
  if (!open || adding)
    return school && settings && !adding ? (
      <SignIn
        {...{
          school,
          settings,
          notice,
          setNotice,
          begin,
          enter: enterNew,
          change,
          others,
          openSchool,
        }}
      />
    ) : (
      <SchoolCode
        home={home}
        others={adding ? [] : others}
        openSchool={openSchool}
        back={adding ? stopAdding : undefined}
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
          enterNew(next).then(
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
      <SchoolsContext.Provider value={schools}>
        {working ? <WorkApp /> : <MobileApp />}
      </SchoolsContext.Provider>
    </WorkspaceContext.Provider>
  )
}
