import { useState } from 'react'
import { ArrowRight, ChevronDown } from 'lucide-react'
import type { FamilyInbox, Learning, Messages } from '@campus/contracts'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { count, lectureState, nextLabel, useNow, waiting } from '@campus/workspace/lib/lectures'
import { classOf, daysBetween, firstName, shortDay, time, usePhone, type Phone } from './phone'
import type { View } from './route'
import { useData } from './store'
import {
  Card,
  Icon,
  Initial,
  Pending,
  Pill,
  Row,
  Screen,
  Sheet,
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
  const about = `Parent of ${firstName(child.name)}, ${classOf(child)}`
  const several = phone.family.children.length > 1
  return (
    <Screen
      home
      title={'Hello ' + firstName(phone.person)}
      sub={
        !parent ? (
          `${classOf(child)}, ${phone.school}`
        ) : several ? (
          <button className="m-switch" onClick={() => setChoosing(true)}>
            {about} <ChevronDown size={16} aria-hidden />
          </button>
        ) : (
          about
        )
      }
      lead={parent ? <FeesLead phone={phone} /> : <ClassLead data={learning.data} />}
    >
      <Card title="My school">
        <div className="m-grid">
          {(parent ? parentShortcuts : studentShortcuts).map((x) => (
            <button key={x.label} onClick={() => go(x.view, x.id)}>
              <Icon name={x.icon} size={54} />
              {x.label}
              {x.view === 'messages' && phone.messages > 0 && (
                <b aria-label={phone.messages + ' unread'}>{phone.messages}</b>
              )}
            </button>
          ))}
        </div>
      </Card>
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
              <h2>Choose a child</h2>
              <ul className="m-list">
                {phone.family.children.map((x) => (
                  <Row
                    key={x.id}
                    start={<Initial name={x.name} />}
                    title={x.name}
                    sub={x.active ? classOf(x) : 'Left the school'}
                    end={x.id === child.id ? <Pill>Showing</Pill> : undefined}
                    open={() => (x.id === child.id ? dismiss() : phone.choose(x.id))}
                  />
                ))}
              </ul>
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
    <button className="m-lead" onClick={open}>
      <span>
        <Icon name={icon} size={34} />
      </span>
      <span>
        <small>{small}</small>
        <strong>{big}</strong>
      </span>
      <span>
        <ArrowRight size={18} strokeWidth={2.4} aria-hidden />
      </span>
    </button>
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
          ? [nextLabel(later.next, now.day), later.subject]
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
    <Card
      title="Due soon"
      aside={
        <button className="m-link" onClick={() => go('work')}>
          See all
        </button>
      }
    >
      {work.length ? (
        <ul className="m-list">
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
        </ul>
      ) : (
        <p className="m-note">Everything is handed in. Well done.</p>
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
  const messages = useData<Messages>('messages')
  const mark = record.attendance.find((x) => x.day === today)
  const work = learning.work
    .filter((x) => waiting(x, today))
    .sort((a, b) => a.due.localeCompare(b.due))[0]
  const message = messages.data?.threads.find((x) => x.unread && x.studentId === child.id)
  const alert = inbox.data?.notifications.find((x) => !x.read && x.event !== 'Message')
  const paper = record.papers.find((x) => x.held >= today)
  const quiet = !work && !message && !alert && !paper
  return (
    <Card
      title={firstName(child.name) + ' today'}
      aside={
        mark ? (
          <Pill tone={marks[mark.status][0]}>{marks[mark.status][1]}</Pill>
        ) : (
          <Pill tone="quiet">Not marked yet</Pill>
        )
      }
    >
      <ul className="m-list">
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
            start={<Icon name="notices" />}
            title={alert.subject}
            sub={alert.body}
            open={() => go('alerts')}
          />
        )}
      </ul>
      {quiet && <p className="m-note">Nothing needs your attention.</p>}
    </Card>
  )
}
