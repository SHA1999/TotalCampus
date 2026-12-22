'use client'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  Check,
  ClipboardList,
  House,
  WalletCards,
  type LucideIcon,
} from 'lucide-react'
import type { Family, FamilyChild, FamilyInbox, FamilyRecord, Messages } from '@campus/contracts'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import '@fontsource-variable/figtree'
import { AlertsScreen } from './AlertsScreen'
import { AttendanceScreen } from './AttendanceScreen'
import { FeesScreen } from './FeesScreen'
import { HomeScreen } from './HomeScreen'
import { LessonsScreen, SubjectScreen } from './LessonsScreen'
import { ChatScreen, MessagesScreen } from './MessagesScreen'
import { PhoneContext, type Phone } from './phone'
import { ProfileScreen } from './ProfileScreen'
import { ResultsScreen } from './ResultsScreen'
import { useRoute, type View } from './route'
import { BusScreen, NoticesScreen } from './SchoolScreens'
import { Store, StoreContext, useData, useToken } from './store'
import { TaskScreen } from './TaskScreen'
import { TimetableScreen } from './TimetableScreen'
import { Pending } from './ui'
import { WorkScreen } from './WorkScreen'
import './mobile.css'

const screens: Record<View, () => React.ReactNode> = {
  home: HomeScreen,
  timetable: TimetableScreen,
  lessons: LessonsScreen,
  subject: SubjectScreen,
  work: WorkScreen,
  task: TaskScreen,
  attendance: AttendanceScreen,
  results: ResultsScreen,
  fees: FeesScreen,
  bus: BusScreen,
  notices: NoticesScreen,
  alerts: AlertsScreen,
  messages: MessagesScreen,
  chat: ChatScreen,
  profile: ProfileScreen,
}

type Tab = { view: View; label: string; Icon: LucideIcon }
const home: Tab = { view: 'home', label: 'Home', Icon: House }
const studentTabs: Tab[] = [
  home,
  { view: 'timetable', label: 'Timetable', Icon: CalendarDays },
  { view: 'lessons', label: 'Lessons', Icon: BookOpen },
  { view: 'work', label: 'Classwork', Icon: ClipboardList },
]
const parentTabs: Tab[] = [
  home,
  { view: 'attendance', label: 'Attendance', Icon: CalendarDays },
  { view: 'fees', label: 'Fees', Icon: WalletCards },
  { view: 'results', label: 'Results', Icon: BarChart3 },
]
// Screens below a menu item keep that item marked.
const under: Partial<Record<View, View>> = { subject: 'lessons', task: 'work' }

// The phone app for students and parents. It uses the same records and rules as the portal and LMS.
export function MobileApp() {
  const token = useToken()
  const store = useMemo(() => new Store(token), [token])
  return (
    <StoreContext.Provider value={store}>
      <div className="m-app">
        <FamilyApp />
      </div>
    </StoreContext.Provider>
  )
}

const remembered = 'tc-phone-student'
function FamilyApp() {
  const { data, error, reload } = useData<Family>('portal')
  const [chosen, setChosen] = useState(() => sessionStorage.getItem(remembered))
  const { signOut } = useWorkspace()
  if (!data)
    return (
      <div className="m-start">
        <Pending error={error} reload={reload} />
      </div>
    )
  const child = data.children.find((x) => x.id === chosen) ?? data.children[0]
  if (!child)
    return (
      <div className="m-start">
        <section className="m-card m-empty">
          <h1>No student linked yet</h1>
          <p>Ask the school office to verify your sign-in and link it to a student.</p>
          <button className="m-button soft" onClick={() => void reload()}>
            Check again
          </button>
          <button className="m-link" onClick={() => void signOut()}>
            Sign out
          </button>
        </section>
      </div>
    )
  return (
    <ChildApp
      key={child.id}
      family={data}
      child={child}
      choose={(id) => {
        sessionStorage.setItem(remembered, id)
        setChosen(id)
      }}
    />
  )
}

function ChildApp({
  family,
  child,
  choose,
}: {
  family: Family
  child: FamilyChild
  choose: (id: string) => void
}) {
  const { data: session } = useWorkspace()
  const { route, go, back } = useRoute()
  const record = useData<FamilyRecord>('portal/students/' + child.id)
  const inbox = useData<FamilyInbox>('portal/notifications')
  const messages = useData<Messages>('messages')
  const { shown, toast } = useToast()
  const parent = child.relationship !== null
  const tabs = parent ? parentTabs : studentTabs
  const tab = tabs.some((x) => x.view === route.view)
  useFresh(['portal', 'portal/students/' + child.id, 'portal/notifications', 'messages'])
  if (!record.data)
    return (
      <div className="m-start">
        <Pending error={record.error} reload={record.reload} />
      </div>
    )
  const phone: Phone = {
    family,
    child,
    record: record.data,
    refresh: record.reload,
    parent,
    today: family.today,
    school: session.name,
    // Students see their own name. A parent has a name of their own on the sign-in.
    person: parent ? session.operator : child.name,
    unread: inbox.data?.unread ?? 0,
    messages: parent
      ? (messages.data?.threads.filter((x) => x.unread && x.studentId === child.id).length ?? 0)
      : 0,
    route,
    tab,
    go: (view, id) => go(view, id, tabs.some((x) => x.view === view) ? 'tab' : 'push'),
    back,
    choose,
    toast,
  }
  const Current = screens[route.view]
  return (
    <PhoneContext.Provider value={phone}>
      <Current key={route.view + (route.id ?? '') + route.depth} />
      {route.view !== 'chat' && (
        <Menu
          tabs={tabs}
          active={tabs.findIndex((x) => x.view === (under[route.view] ?? route.view))}
          go={phone.go}
        />
      )}
      <div className="m-toast" role="status" data-shown={shown.on}>
        <Check size={17} aria-hidden />
        {shown.text}
      </div>
    </PhoneContext.Provider>
  )
}

// The floating menu. A green copy of the items lies on top and is cut to the active one,
// so the label and its background change colour together while the pill slides.
function Menu({ tabs, active, go }: { tabs: Tab[]; active: number; go: Phone['go'] }) {
  const last = useRef(0)
  if (active >= 0) last.current = active
  const items = (copy: boolean) =>
    tabs.map(({ view, label, Icon }, i) => {
      const inside = (
        <>
          <Icon size={22} strokeWidth={copy ? 2 : 1.8} aria-hidden />
          {label}
        </>
      )
      return copy ? (
        <span key={view}>{inside}</span>
      ) : (
        <button
          key={view}
          aria-current={i === active ? 'page' : undefined}
          onClick={() => go(view)}
        >
          {inside}
        </button>
      )
    })
  return (
    <nav className="m-menu" aria-label="Main">
      <div>{items(false)}</div>
      <div
        className="m-menu-active"
        aria-hidden
        data-shown={active >= 0}
        style={{ '--at': last.current, '--rest': tabs.length - 1 - last.current } as CSSProperties}
      >
        {items(true)}
      </div>
    </nav>
  )
}

function useToast() {
  const [shown, setShown] = useState({ text: '', on: false })
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const toast = useCallback((text: string) => {
    clearTimeout(timer.current)
    setShown({ text, on: true })
    timer.current = setTimeout(() => setShown({ text, on: false }), 2600)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  return { shown, toast }
}

// Phones keep an app open for days. Load the main records again when someone comes back to it.
function useFresh(paths: string[]) {
  const loads = paths.map((path) => useData(path).reload)
  const latest = useRef(loads)
  latest.current = loads
  useEffect(() => {
    let left = 0
    const changed = () => {
      if (document.hidden) left = Date.now()
      else if (left && Date.now() - left > 60000) latest.current.forEach((load) => void load())
    }
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  }, [])
}
