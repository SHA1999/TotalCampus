import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { Animated, AppState, StyleSheet, View as Box } from 'react-native'
import { NavigationContainer, type ParamListBase, type RouteProp } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  BookOpen,
  CalendarDays,
  ChartColumn,
  Check,
  ClipboardList,
  House,
  WalletCards,
  type LucideIcon,
} from './glyphs'
import type {
  Family,
  FamilyBuses,
  FamilyChild,
  FamilyInbox,
  FamilyRecord,
  Messages,
} from '@campus/contracts'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { hasSeveral } from '@campus/workspace/lib/child'
import { keepChild, keptChild } from '../start/kept'
import { useOpening } from '../start/Opening'
import { useSchools } from '../start/schools'
import { color, installed, menuEdge, lifted } from '../theme'
import { startAlerts } from '../alerts/push'
import { AlertsScreen, PhoneTaps } from './AlertsScreen'
import { AttendanceScreen } from './AttendanceScreen'
import { Button, Fill, Heading, Note, Press, TextButton, Txt, easeOut } from './basics'
import { FeesScreen } from './FeesScreen'
import { HomeScreen } from './HomeScreen'
import { LessonsScreen, SubjectScreen } from './LessonsScreen'
import { ChatScreen, MessagesScreen } from './MessagesScreen'
import { PhoneContext, usePhone, type Phone } from './phone'
import { ProfileScreen } from './ProfileScreen'
import { ResultsScreen } from './ResultsScreen'
import { back, go, linking, pages, stack, under, views, type Pages, type View } from './route'
import { BusScreen, NoticesScreen, busesPath, onMap } from './SchoolScreens'
import { Store, StoreContext, useData, useStore, useToken } from './store'
import { TaskScreen } from './TaskScreen'
import { TimetableScreen } from './TimetableScreen'
import { Alone, Card, Pending, styles as shared, useSlide } from './ui'
import { WorkScreen } from './WorkScreen'

const screens: Record<View, ComponentType> = {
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
  { view: 'results', label: 'Results', Icon: ChartColumn },
]
// Without the LMS a student has the same tabs as a parent.
const tabsOf = ({ parent, learning }: Pick<Phone, 'parent' | 'learning'>) =>
  parent || !learning ? parentTabs : studentTabs
const isTab = (phone: Pick<Phone, 'parent' | 'learning'>, view: View) =>
  tabsOf(phone).some((x) => x.view === view)

const Stack = createNativeStackNavigator<Pages>()

// The phone app for students and parents. It uses the same records and rules as the portal and LMS.
export function MobileApp() {
  const token = useToken()
  const store = useMemo(() => new Store(token), [token])
  return (
    <StoreContext.Provider value={store}>
      <FamilyApp />
    </StoreContext.Provider>
  )
}

function FamilyApp() {
  const { data, error, reload } = useData<Family>('portal')
  const [chosen, setChosen] = useState(() => ({
    ...keptChild(),
    view: undefined as View | undefined,
  }))
  const { signOut } = useWorkspace()
  const { sides } = useSchools()
  const { loaded } = useOpening()
  // The opening screen covers the app until there is something to show.
  const settled = !!error || (!!data && !data.children.length)
  useEffect(() => {
    if (settled) loaded()
  }, [settled, loaded])
  if (!data)
    return (
      <Alone>
        <Pending error={error} reload={reload} />
      </Alone>
    )
  const child = data.children.find((x) => x.id === chosen.id) ?? data.children[0]
  if (!child)
    return (
      <Alone>
        <Card label="No student" style={shared.empty}>
          <Heading level={1}>No student linked yet</Heading>
          <Note style={shared.center}>
            Ask the school office to verify your sign-in and link it to a student.
          </Note>
          <Button soft style={shared.wide} onPress={() => void reload()}>
            Check again
          </Button>
          {sides && (
            <TextButton style={{ alignSelf: 'center' }} onPress={() => sides.choose(true)}>
              My work
            </TextButton>
          )}
          <TextButton style={{ alignSelf: 'center' }} onPress={() => void signOut()}>
            Sign out
          </TextButton>
        </Card>
      </Alone>
    )
  return (
    <ChildApp
      key={child.id + (chosen.all ? ' all' : '')}
      family={data}
      child={child}
      start={chosen.view}
      all={hasSeveral(data.children) && chosen.all}
      choose={(id, view) => {
        // A page about one child does not change what Home shows.
        const next = {
          id: id ?? child.id,
          all: view === 'home' || !hasSeveral(data.children) ? id === null : chosen.all,
        }
        keepChild(next)
        setChosen({ ...next, view })
      }}
    />
  )
}

function ChildApp({
  family,
  child,
  all,
  start,
  choose,
}: {
  family: Family
  child: FamilyChild
  all: boolean
  start?: View
  choose: Phone['choose']
}) {
  const { data: session, token } = useWorkspace()
  const [ready, setReady] = useState(false)
  const record = useData<FamilyRecord>('portal/students/' + child.id)
  const inbox = useData<FamilyInbox>('portal/notifications')
  const messages = useData<Messages>('messages')
  const bus = useData<FamilyBuses>(busesPath)
  const { toast, shown } = useToast()
  const [at, setAt] = useState<{ view: View; id?: string }>({ view: start ?? 'home' })
  const { view } = at
  const parent = child.relationship !== null
  // A server from before this choice does not say what it runs.
  const learning = session.permissions.installed?.includes('LMS') ?? true
  const tabs = tabsOf({ parent, learning })
  const look = () => {
    const route = pages.getCurrentRoute()
    const { id } = (route?.params ?? {}) as { id?: string }
    setAt({ view: (route?.name as View | undefined) ?? 'home', id })
  }
  const { loaded } = useOpening()
  const settled = !!record.data || !!record.error
  useEffect(() => {
    if (settled) loaded()
  }, [settled, loaded])
  useEffect(() => (parent ? startAlerts(token) : undefined), [parent, token])
  useFresh()
  if (!record.data)
    return (
      <Alone>
        <Pending error={record.error} reload={record.reload} />
      </Alone>
    )
  const phone: Phone = {
    family,
    child,
    record: record.data,
    refresh: record.reload,
    parent,
    learning,
    all,
    today: family.today,
    school: session.name,
    // Students see their own name. A parent has a name of their own on the sign-in.
    person: parent ? session.operator : child.name,
    unread: inbox.data?.unread ?? 0,
    messages: parent ? (messages.data?.threads.filter((x) => x.unread).length ?? 0) : 0,
    tab: false,
    go: (next, id) => go(next, id, isTab({ parent, learning }, next)),
    back,
    choose,
    toast,
  }
  return (
    <PhoneContext.Provider value={phone}>
      <NavigationContainer
        ref={pages}
        linking={linking}
        initialState={start && stack(start)}
        documentTitle={{ enabled: false }}
        onReady={() => {
          look()
          setReady(true)
        }}
        onStateChange={look}
      >
        <Stack.Navigator
          screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.ground } }}
        >
          {views.map((name) => (
            <Stack.Screen
              key={name}
              name={name}
              component={Page}
              // Menu items only fade, because people use them all day.
              options={isTab({ parent, learning }, name) ? { animation: 'fade' } : undefined}
            />
          ))}
        </Stack.Navigator>
      </NavigationContainer>
      {/* The live map fills the screen. */}
      {view !== 'chat' && !(view === 'bus' && onMap(bus.data, at.id)) && (
        <Menu tabs={tabs} active={tabs.findIndex((x) => x.view === under(view))} go={phone.go} />
      )}
      {ready && parent && <PhoneTaps school={session.school} />}
      {shown}
    </PhoneContext.Provider>
  )
}

// Tells each screen which one it is.
function Page({ route }: { route: RouteProp<ParamListBase> }) {
  const phone = usePhone()
  const view = route.name as View
  const Current = screens[view]
  const { id } = (route.params ?? {}) as { id?: string }
  return (
    <PhoneContext.Provider value={{ ...phone, id, tab: isTab(phone, view) }}>
      <Current />
    </PhoneContext.Provider>
  )
}

// The floating menu. A green copy of the items slides inside the pill in the other direction,
// so the label and its background change colour together.
function Menu({ tabs, active, go }: { tabs: Tab[]; active: number; go: Phone['go'] }) {
  const { bottom } = useSafeAreaInsets()
  const last = useRef(0)
  if (active >= 0) last.current = active
  const { width, measure, place } = useSlide(last.current, tabs.length, 12)
  const item = ({ label, Icon }: Tab, on: boolean) => (
    <>
      <Icon size={22} strokeWidth={on ? 2 : 1.8} color={on ? color.white : color.muted} />
      <Txt
        size={11.5}
        weight={600}
        tone={on ? color.white : color.muted}
        numberOfLines={1}
        maxFontSizeMultiplier={1.15}
      >
        {label}
      </Txt>
    </>
  )
  return (
    <Box
      role="navigation"
      aria-label="Main"
      onLayout={measure}
      style={[styles.menu, { bottom: menuEdge(bottom) }]}
    >
      {tabs.map((tab, i) => (
        <Press
          key={tab.view}
          fade
          aria-label={tab.label}
          state={{ selected: i === active }}
          onPress={() => go(tab.view)}
          style={[styles.item, { flex: 1 }]}
        >
          {item(tab, false)}
        </Press>
      ))}
      <Animated.View
        aria-hidden
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.window,
          { width, opacity: active >= 0 ? 1 : 0, transform: [{ translateX: place }] },
        ]}
      >
        <Fill />
        <Animated.View
          style={[styles.copy, { transform: [{ translateX: Animated.multiply(place, -1) }] }]}
        >
          {tabs.map((tab) => (
            <Box key={tab.view} style={[styles.item, { width }]}>
              {item(tab, true)}
            </Box>
          ))}
        </Animated.View>
      </Animated.View>
    </Box>
  )
}

function useToast() {
  const [text, setText] = useState('')
  const { bottom } = useSafeAreaInsets()
  const up = useRef(new Animated.Value(0)).current
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const toast = useCallback(
    (next: string) => {
      clearTimeout(timer.current)
      const move = (toValue: number) =>
        Animated.timing(up, {
          toValue,
          duration: 220,
          easing: easeOut,
          useNativeDriver: installed,
        }).start()
      setText(next)
      move(1)
      timer.current = setTimeout(() => move(0), 2600)
    },
    [up],
  )
  useEffect(() => () => clearTimeout(timer.current), [])
  const shown = (
    <Animated.View
      role="status"
      aria-live="polite"
      pointerEvents="none"
      style={[
        styles.toast,
        {
          bottom: 84 + menuEdge(bottom),
          opacity: up,
          transform: [{ translateY: up.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
        },
      ]}
    >
      <Check size={17} color={color.white} />
      <Txt weight={600} tone={color.white}>
        {text}
      </Txt>
    </Animated.View>
  )
  return { shown, toast }
}

// Phones keep an app open for days. Load the open screens again when someone comes back to it.
function useFresh() {
  const store = useStore()
  useEffect(() => {
    let left = 0
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') left ||= Date.now()
      else {
        if (left && Date.now() - left > 60000) void store.refresh()
        left = 0
      }
    })
    return () => listener.remove()
  }, [store])
}

const styles = StyleSheet.create({
  menu: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    padding: 6,
    borderRadius: 999,
    backgroundColor: color.white,
    boxShadow: lifted,
  },
  item: {
    minHeight: 54,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  window: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    left: 6,
    overflow: 'hidden',
    borderRadius: 999,
  },
  copy: { flexDirection: 'row' },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: color.text,
  },
})
