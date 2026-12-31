import { StyleSheet, View as Box } from 'react-native'
import { ArrowRight } from './glyphs'
import { Events } from './Events'
import { useIsFocused } from '@react-navigation/native'
import type {
  FamilyBill,
  FamilyBills,
  FamilyBuses,
  FamilyInbox,
  FamilyToday,
  Learning,
  Messages,
} from '@campus/contracts'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { count, lectureState, nextLabel, useNow, waiting } from '@campus/workspace/lib/lectures'
import { color } from '../theme'
import { alertIcon, useOpenAlert } from './AlertsScreen'
import { usePolled } from './bus/poll'
import { liveWords } from './bus/words'
import { busesPath, riders } from './SchoolScreens'
import { Note, Press, TextButton, Txt } from './basics'
import {
  classOf,
  daysBetween,
  firstName,
  placeOf,
  shortDay,
  time,
  usePhone,
  type Phone,
} from './phone'
import type { View } from './route'
import { useData } from './store'
import {
  Card,
  Icon,
  Initial,
  List,
  Pending,
  Pill,
  Row,
  Screen,
  type IconName,
  type Tone,
} from './ui'
import { DuePill } from './WorkScreen'

type Shortcut = { label: string; icon: IconName; view: View; id?: string }
const studentShortcuts: Shortcut[] = [
  { label: 'Timetable', icon: 'timetable', view: 'timetable' },
  { label: 'Lessons', icon: 'lessons', view: 'lessons' },
  { label: 'Homework', icon: 'homework', view: 'work', id: 'homework' },
  { label: 'Quizzes', icon: 'quiz', view: 'work', id: 'quizzes' },
  { label: 'Attendance', icon: 'attendance', view: 'attendance' },
  { label: 'Results', icon: 'results', view: 'results' },
  { label: 'School bus', icon: 'bus', view: 'bus' },
  { label: 'Notices', icon: 'notices', view: 'notices' },
]
const parentShortcuts: Shortcut[] = [
  { label: 'Attendance', icon: 'attendance', view: 'attendance' },
  { label: 'Fees', icon: 'fees', view: 'fees' },
  { label: 'Results', icon: 'results', view: 'results' },
  { label: 'Homework', icon: 'homework', view: 'work' },
  { label: 'School bus', icon: 'bus', view: 'bus' },
  { label: 'Timetable', icon: 'timetable', view: 'timetable' },
  { label: 'Messages', icon: 'messages', view: 'messages' },
  { label: 'Notices', icon: 'notices', view: 'notices' },
]

export function HomeScreen() {
  const phone = usePhone()
  const { family, child, parent, all, go } = phone
  const { data: found } = usePolled<FamilyBuses>(busesPath, 20, useIsFocused())
  const live = found?.buses.filter((x) => x.trip && (all || x.children.includes(child.id))) ?? []
  const children = family.children.filter((x) => x.active)
  const shortcuts = (parent ? parentShortcuts : studentShortcuts).filter(
    (x) => phone.learning || !['lessons', 'work'].includes(x.view),
  )
  return (
    <Screen
      home
      perChild
      title={'Hello ' + firstName(phone.person)}
      sub={
        all
          ? phone.school
          : parent
            ? `Parent of ${firstName(child.name)}, ${placeOf(child)}`
            : `${classOf(child)}, ${phone.school}`
      }
      lead={
        live.length ? (
          <Lead
            icon="bus"
            small={
              live.length > 1
                ? 'School buses, live'
                : all
                  ? riders(children, live[0]) + ', live'
                  : 'School bus, live'
            }
            big={live.length > 1 ? `${live.length} on the road` : liveWords(live[0]).title}
            open={() => go('bus', live.length > 1 ? undefined : live[0].children[0])}
          />
        ) : all ? (
          <FamilyFeesLead />
        ) : parent ? (
          <FeesLead phone={phone} />
        ) : (
          <StudentLead />
        )
      }
    >
      {all && <Children buses={live} />}
      <Card title="My school">
        <Box style={styles.grid}>
          {shortcuts.map((x) => {
            const unread = x.view === 'messages' ? phone.messages : 0
            return (
              <Press
                key={x.label}
                aria-label={unread ? `${x.label}, ${unread} unread` : x.label}
                onPress={() => go(x.view, x.id)}
                style={styles.shortcut}
              >
                <Icon name={x.icon} size={54} />
                <Txt
                  size={12.5}
                  weight={600}
                  tone="#26324a"
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.15}
                >
                  {x.label}
                </Txt>
                {unread > 0 && (
                  <Box style={styles.badge}>
                    <Txt size={11.5} weight={700} style={{ lineHeight: 15 }}>
                      {unread}
                    </Txt>
                  </Box>
                )}
              </Press>
            )
          })}
        </Box>
      </Card>
      <Events />
      {!all && <OneChild />}
    </Screen>
  )
}

function OneChild() {
  const { child, parent, learning } = usePhone()
  const { data, error, reload } = useData<Learning>('learning/students/' + child.id)
  if (!parent && !learning) return null
  if (!data) return <Pending error={error} reload={reload} />
  return parent ? <ChildToday learning={data} /> : <DueSoon learning={data} />
}
function StudentLead() {
  const { child } = usePhone()
  return <ClassLead data={useData<Learning>('learning/students/' + child.id).data} />
}

// A card for every child: at school or not, what is due, and where the bus is.
function Children({ buses }: { buses: FamilyBuses['buses'] }) {
  const { family, choose, go } = usePhone()
  const { data, error, reload } = useData<FamilyToday>('portal/today')
  const inbox = useData<FamilyInbox>('portal/notifications')
  const messages = useData<Messages>('messages')
  const alerts = useOpenAlert()
  if (!data) return <Pending error={error} reload={reload} />
  const notice = inbox.data?.notifications.find((x) => !x.read && x.event === 'Notice')
  return (
    <>
      {family.children.map((child) => {
        const now = data.children.find((x) => x.id === child.id)
        if (!now) return null
        const { work, waiting, paper } = now
        const bus = buses.find((x) => x.children.includes(child.id))
        const message = messages.data?.threads.find((x) => x.unread && x.studentId === child.id)
        const alert = inbox.data?.notifications.find(
          (x) =>
            !x.read &&
            x.studentId === child.id &&
            // Notices are for the whole family. Messages have a line of their own, and what is
            // left to pay for all children is at the top.
            !['Message', 'Notice', 'Fee due'].includes(x.event),
        )
        const soon = paper && daysBetween(data.today, paper.held) < 8 && paper
        const [tone, text] = markOf(now.attendance)
        return (
          <Card
            key={child.id}
            label={firstName(child.name) + ' today'}
            style={{ paddingVertical: 12 }}
          >
            <List>
              <Row
                start={<Initial name={child.name} />}
                title={firstName(child.name)}
                sub={placeOf(child)}
                end={<Pill tone={tone}>{text}</Pill>}
                open={() => choose(child.id, 'home')}
              />
              {bus && (
                <Row
                  start={<Icon name="bus" />}
                  title={liveWords(bus).title}
                  sub={liveWords(bus).sub}
                  end={<Pill tone="solid">Live</Pill>}
                  open={() => go('bus', child.id)}
                />
              )}
              {message && (
                <Row
                  start={<Icon name="messages" />}
                  title={'Message from ' + message.staffName}
                  sub={message.last ?? message.subject}
                  open={() => go('chat', message.id)}
                />
              )}
              {alert && (
                <Row
                  start={<Icon name={alertIcon(alert)} />}
                  title={alert.subject}
                  sub={alert.body}
                  open={() => alerts.open(alert)}
                />
              )}
              {work && (
                <Row
                  start={<Icon name={work.kind === 'Quiz' ? 'quiz' : 'homework'} />}
                  title={waiting > 1 ? count(waiting, 'piece') + ' of homework to do' : work.title}
                  sub={waiting > 1 ? 'First: ' + work.title : work.subject}
                  end={<DuePill work={{ ...work, submitted: null }} today={data.today} />}
                  open={() => choose(child.id, 'work')}
                />
              )}
              {soon && (
                <Paper paper={soon} today={data.today} open={() => choose(child.id, 'results')} />
              )}
            </List>
          </Card>
        )
      })}
      {notice && (
        <Card label="From school" style={{ paddingVertical: 12 }}>
          <Row
            start={<Icon name="notices" />}
            title={notice.subject}
            sub={notice.body}
            open={() => alerts.open(notice)}
          />
        </Card>
      )}
      {alerts.shown}
    </>
  )
}

function Paper({
  paper,
  today,
  open,
}: {
  paper: NonNullable<FamilyToday['children'][number]['paper']>
  today: string
  open: () => void
}) {
  const days = daysBetween(today, paper.held)
  return (
    <Row
      start={<Icon name="timetable" />}
      title={`${paper.exam}, ${paper.subject}`}
      sub={`${shortDay(paper.held)}, ${time(paper.starts)}`}
      end={
        days < 8 ? (
          <Pill tone="warn">{days ? 'In ' + count(days, 'day') : 'Today'}</Pill>
        ) : undefined
      }
      open={open}
    />
  )
}

// The one thing to know first, on a glass pill in the header.
function Lead({
  icon,
  small,
  big,
  open,
}: {
  icon: IconName
  small: string
  big: string
  open: () => void
}) {
  return (
    <Press onPress={open} style={styles.lead}>
      <Box style={styles.leadIcon}>
        <Icon name={icon} size={34} />
      </Box>
      <Box style={{ flex: 1 }}>
        <Txt size={12.5} tone={color.mint}>
          {small}
        </Txt>
        <Txt size={19} weight={800} tone={color.white} numberOfLines={1} style={{ lineHeight: 23 }}>
          {big}
        </Txt>
      </Box>
      <Box style={[styles.leadIcon, { width: 38, height: 38 }]}>
        <ArrowRight size={18} strokeWidth={2.4} color={color.green} />
      </Box>
    </Press>
  )
}

function ClassLead({ data }: { data?: Learning }) {
  const { go } = usePhone()
  const now = useNow()
  const today = data?.week.lectures.filter((x) => x.day === now.day) ?? []
  const current = today.find((x) => lectureState(x, now) === 'Now')
  const next = today
    .filter((x) => lectureState(x, now) === 'Later')
    .sort((a, b) => (a.starts ?? '').localeCompare(b.starts ?? ''))[0]
  const later = data?.subjects
    .filter((x) => x.next)
    .sort((a, b) => (a.next!.day + a.next!.starts).localeCompare(b.next!.day + b.next!.starts))[0]
  const [small, big] = !data
    ? ['Next class', '…']
    : current
      ? [`Now, until ${time(current.ends!)}`, current.subject]
      : next
        ? [`Next class, ${time(next.starts!)}`, next.subject]
        : later
          ? [nextLabel(later.next, now.day).replace(/\d\d:\d\d/, time), later.subject]
          : ['Next class', 'None planned']
  return <Lead icon="timetable" small={small} big={big} open={() => go('timetable')} />
}

// What is left to pay for all children together.
function FamilyFeesLead() {
  const { go, family } = usePhone()
  const { data } = useData<FamilyBills>('portal/bills')
  const bills = data?.flatMap((x) => x.bills) ?? []
  if (data && !bills.some((x) => x.outstanding > 0))
    return (
      <Lead
        icon="fees"
        small={`Fees for ${count(family.children.length, 'child', 'children')}`}
        big="Nothing to pay"
        open={() => go('fees')}
      />
    )
  return <FeesDue bills={bills} />
}
function FeesLead({ phone: { record, go } }: { phone: Phone }) {
  if (record.bills.some((x) => x.outstanding > 0)) return <FeesDue bills={record.bills} />
  return (
    <Lead
      icon="attendance"
      small="Attendance this year"
      big={record.percent === null ? 'Not marked yet' : record.percent + '%'}
      open={() => go('attendance')}
    />
  )
}
function FeesDue({ bills }: { bills: FamilyBill[] }) {
  const { go, today } = usePhone()
  const open = bills.filter((x) => x.outstanding > 0)
  const due = open.reduce((sum, x) => sum + x.outstanding, 0)
  const first = open.map((x) => x.due).sort()[0]
  return (
    <Lead
      icon="fees"
      small={first ? (first < today ? 'Fees were due ' : 'Fees due by ') + pretty(first) : 'Fees'}
      big={first ? exactMoney(due) : '…'}
      open={() => go('fees')}
    />
  )
}

function DueSoon({ learning }: { learning: Learning }) {
  const { today, go } = usePhone()
  const work = learning.work
    .filter((x) => waiting(x, today))
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, 3)
  return (
    <Card title="Due soon" aside={<TextButton onPress={() => go('work')}>See all</TextButton>}>
      {work.length ? (
        <List>
          {work.map((x) => (
            <Row
              key={x.id}
              start={<Icon name={x.kind === 'Quiz' ? 'quiz' : 'homework'} />}
              title={x.title}
              sub={x.subject}
              end={<DuePill work={x} today={today} />}
              open={() => go('task', x.id)}
            />
          ))}
        </List>
      ) : (
        <Note>Everything is handed in. Well done.</Note>
      )}
    </Card>
  )
}

const marks: Record<string, [Tone, string]> = {
  Present: ['good', 'At school'],
  Late: ['warn', 'Came late'],
  Absent: ['bad', 'Absent'],
  'Half day': ['warn', 'Half day'],
  Leave: ['quiet', 'On leave'],
}
const markOf = (status?: string | null) =>
  status ? marks[status] : (['quiet', 'Not marked yet'] as [Tone, string])
function ChildToday({ learning }: { learning: Learning }) {
  const { record, today, child, go } = usePhone()
  const inbox = useData<FamilyInbox>('portal/notifications')
  const alerts = useOpenAlert()
  const messages = useData<Messages>('messages')
  const mark = record.attendance.find((x) => x.day === today)
  const work = learning.work
    .filter((x) => waiting(x, today))
    .sort((a, b) => a.due.localeCompare(b.due))[0]
  const message = messages.data?.threads.find((x) => x.unread && x.studentId === child.id)
  const alert = inbox.data?.notifications.find((x) => !x.read && x.event !== 'Message')
  const paper = record.papers.find((x) => x.held >= today)
  const quiet = !work && !message && !alert && !paper
  const [tone, text] = markOf(mark?.status)
  return (
    <Card title={firstName(child.name) + ' today'} aside={<Pill tone={tone}>{text}</Pill>}>
      {quiet ? (
        <Note>Nothing needs your attention.</Note>
      ) : (
        <List>
          {message && (
            <Row
              start={<Icon name="messages" />}
              title={'Message from ' + message.staffName}
              sub={message.last ?? message.subject}
              open={() => go('chat', message.id)}
            />
          )}
          {work && (
            <Row
              start={<Icon name={work.kind === 'Quiz' ? 'quiz' : 'homework'} />}
              title={work.title}
              sub={work.subject}
              end={<DuePill work={work} today={today} />}
              open={() => go('task', work.id)}
            />
          )}
          {paper && <Paper paper={paper} today={today} open={() => go('results')} />}
          {alert && (
            <Row
              start={<Icon name={alertIcon(alert)} />}
              title={alert.subject}
              sub={alert.body}
              open={() => alerts.open(alert)}
            />
          )}
        </List>
      )}
      {alerts.shown}
    </Card>
  )
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, marginHorizontal: -8 },
  shortcut: { width: '25%', flexDirection: 'column', gap: 7, paddingVertical: 4 },
  badge: {
    position: 'absolute',
    top: 0,
    right: '18%',
    minWidth: 22,
    paddingHorizontal: 5,
    borderWidth: 2,
    borderColor: color.white,
    borderRadius: 999,
    alignItems: 'center',
    backgroundColor: color.orange,
  },
  lead: {
    width: 262,
    marginTop: 18,
    padding: 7,
    gap: 11,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.38)',
    borderRadius: 999,
    backgroundColor: 'rgba(12, 88, 63, 0.72)',
  },
  leadIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.white,
  },
})
