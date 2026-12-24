import { useState, type ReactNode } from 'react'
import { StyleSheet, View as Box } from 'react-native'
import { ArrowRight, ChevronDown } from './glyphs'
import { Events } from './Events'
import { useIsFocused } from '@react-navigation/native'
import type { FamilyBus, FamilyInbox, Learning, Messages } from '@campus/contracts'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { count, lectureState, nextLabel, useNow, waiting } from '@campus/workspace/lib/lectures'
import { color } from '../theme'
import { alertIcon, useOpenAlert } from './AlertsScreen'
import { usePolled } from './bus/poll'
import { liveWords } from './bus/words'
import { busPath } from './SchoolScreens'
import { Heading, Note, Press, TextButton, Txt } from './basics'
import { classOf, daysBetween, firstName, shortDay, time, usePhone, type Phone } from './phone'
import type { View } from './route'
import { Sheet } from './Sheet'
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
  const { child, parent, go } = phone
  const [choosing, setChoosing] = useState(false)
  const learning = useData<Learning>('learning/students/' + child.id)
  const bus = usePolled<FamilyBus>(busPath(child.id), 20, useIsFocused()).data?.bus
  const about = `Parent of ${firstName(child.name)}, ${classOf(child)}`
  const several = phone.family.children.length > 1
  let sub: ReactNode = parent ? about : `${classOf(child)}, ${phone.school}`
  if (parent && several)
    sub = (
      <Press fade onPress={() => setChoosing(true)} style={styles.switch}>
        <Txt size={14.5} tone={color.mint}>
          {about}
        </Txt>
        <ChevronDown size={16} color={color.mint} />
      </Press>
    )
  return (
    <Screen
      home
      title={'Hello ' + firstName(phone.person)}
      sub={sub}
      lead={
        bus?.trip ? (
          <Lead
            icon="bus"
            small="School bus, live"
            big={liveWords(bus).title}
            open={() => go('bus')}
          />
        ) : parent ? (
          <FeesLead phone={phone} />
        ) : (
          <ClassLead data={learning.data} />
        )
      }
    >
      <Card title="My school">
        <Box style={styles.grid}>
          {(parent ? parentShortcuts : studentShortcuts).map((x) => {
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
      {!learning.data ? (
        <Pending error={learning.error} reload={learning.reload} />
      ) : parent ? (
        <ChildToday learning={learning.data} />
      ) : (
        <DueSoon learning={learning.data} />
      )}
      {choosing && (
        <Sheet label="Choose a child" close={() => setChoosing(false)}>
          {(dismiss) => (
            <>
              <Heading size={22} weight={800}>
                Choose a child
              </Heading>
              <List>
                {phone.family.children.map((x) => (
                  <Row
                    key={x.id}
                    start={<Initial name={x.name} />}
                    title={x.name}
                    sub={x.active ? classOf(x) : 'Left the school'}
                    end={x.id === child.id ? <Pill>Showing</Pill> : undefined}
                    open={() =>
                      x.id === child.id ? dismiss() : dismiss(() => phone.choose(x.id, 'home'))
                    }
                  />
                ))}
              </List>
            </>
          )}
        </Sheet>
      )}
    </Screen>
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

function FeesLead({ phone: { record, go, today } }: { phone: Phone }) {
  const open = record.bills.filter((x) => x.outstanding > 0)
  const due = open.reduce((sum, x) => sum + x.outstanding, 0)
  const first = open.map((x) => x.due).sort()[0]
  if (due)
    return (
      <Lead
        icon="fees"
        small={(first < today ? 'Fees were due ' : 'Fees due by ') + pretty(first)}
        big={exactMoney(due)}
        open={() => go('fees')}
      />
    )
  return (
    <Lead
      icon="attendance"
      small="Attendance this year"
      big={record.percent === null ? 'Not marked yet' : record.percent + '%'}
      open={() => go('attendance')}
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
  const [tone, text] = mark ? marks[mark.status] : (['quiet', 'Not marked yet'] as const)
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
          {paper && (
            <Row
              start={<Icon name="timetable" />}
              title={`${paper.exam}, ${paper.subject}`}
              sub={`${shortDay(paper.held)}, ${time(paper.starts)}`}
              end={
                daysBetween(today, paper.held) < 8 ? (
                  <Pill tone="warn">
                    {paper.held === today
                      ? 'Today'
                      : 'In ' + count(daysBetween(today, paper.held), 'day')}
                  </Pill>
                ) : undefined
              }
              open={() => go('results')}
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
        </List>
      )}
      {alerts.shown}
    </Card>
  )
}

const styles = StyleSheet.create({
  switch: { alignSelf: 'flex-start', minHeight: 44, marginTop: -6, gap: 4 },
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
