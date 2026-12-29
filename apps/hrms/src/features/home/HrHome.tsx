'use client'
import {
  ArrowRight,
  Banknote,
  CalendarOff,
  CheckCheck,
  ClipboardCheck,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import type { HrToday } from '@campus/contracts'
import { AppHome } from '@campus/workspace/AppHome'
import { paths } from '@campus/workspace/layouts/navigation'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { money, pretty } from '@campus/workspace/lib/format'
import { useQuery } from '@campus/workspace/lib/useQuery'
import './home.css'

type Task = { path: string; title: string; detail: string }
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const some = (list: string[]) =>
  list.slice(0, 3).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '')

// Work that waits for this person, most pressing first.
function tasks(now: HrToday): Task[] {
  const ending = now.probation ?? []
  const papers = now.ending ?? []
  const list: (Task | false | undefined)[] = [
    now.marked === false && {
      path: paths['Staff attendance'],
      title: 'Staff attendance is not complete today',
      detail: `${count(now.working ?? 0, 'person works', 'people work')} here.`,
    },
    !!now.leave && {
      path: paths['Staff leave'],
      title: count(now.leave, 'leave request to decide', 'leave requests to decide'),
      detail: 'Approve or refuse them in Staff leave.',
    },
    !!ending.length && {
      path: paths['Staff reports'] + '?report=probation',
      title: count(ending.length, 'probation to confirm', 'probations to confirm'),
      detail: some(ending.map((p) => `${p.name} (${pretty(p.ends)})`)),
    },
    !!papers.length && {
      path: paths['Staff reports'] + '?report=documents',
      title: count(papers.length, 'document to renew', 'documents to renew'),
      detail: some(papers.map((p) => `${p.name}: ${p.kind.toLowerCase()} (${pretty(p.ends)})`)),
    },
    !!now.noSalary && {
      path: paths.Payroll,
      title: count(now.noSalary, 'person has no salary', 'people have no salary'),
      detail: 'Payroll leaves them out until you set one.',
    },
    !!now.noBank && {
      path: paths.Staff,
      title: count(now.noBank, 'person has no bank account', 'people have no bank account'),
      detail: 'They have a salary. Open a name in Staff to add where it is paid.',
    },
    !!now.incomplete && {
      path: paths.Staff,
      title: count(now.incomplete, 'profile to complete', 'profiles to complete'),
      detail:
        'Category, employment type, date of birth, phone or emergency contact is missing. Open a name in Staff.',
    },
  ]
  return list.filter((task): task is Task => !!task)
}

type Tile = { path: string; label: string; value: string; note: string; Icon: LucideIcon }
function figures(now: HrToday): Tile[] {
  const { working, closed, present = 0, unmarked = 0, leave = 0, away = [], payroll } = now
  const list: (Tile | false | undefined)[] = [
    working !== undefined && {
      path: paths['Staff attendance'],
      label: 'At work today',
      value: closed ? 'Closed' : unmarked === working ? '–' : String(present),
      note:
        closed ??
        (!working
          ? 'Nobody works here yet'
          : unmarked
            ? `${count(unmarked, 'person', 'people')} still to mark`
            : `Of ${count(working, 'person', 'people')}`),
      Icon: ClipboardCheck,
    },
    working !== undefined && {
      path: paths.Staff,
      label: 'Staff',
      value: String(working),
      note: now.incomplete
        ? count(now.incomplete, 'profile', 'profiles') + ' to complete'
        : 'Working here today',
      Icon: UsersRound,
    },
    now.leave !== undefined && {
      path: paths['Staff leave'],
      label: 'On leave today',
      value: String(away.length),
      note: leave ? count(leave, 'request', 'requests') + ' to decide' : 'No request is waiting',
      Icon: CalendarOff,
    },
    payroll !== undefined && {
      path: paths.Payroll,
      label: 'Last payroll',
      value: payroll ? money(payroll.net) : '–',
      note: payroll
        ? `${new Date(payroll.month + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}, ${count(payroll.employees, 'person', 'people')}`
        : 'No month is final yet',
      Icon: Banknote,
    },
  ]
  return list.filter((tile): tile is Tile => !!tile)
}

export function HrHome() {
  const { data, version } = useWorkspace()
  const router = useRouter()
  const { hrStaff, hrLeave } = data.permissions
  const daily = hrStaff || hrLeave
  const { data: now, error, reload } = useQuery<HrToday>(daily ? 'hrms/today' : undefined, version)
  const waiting = now ? tasks(now) : []
  return (
    <AppHome app="HRMS" title="Human resources" links={!daily}>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {now && (
        <div className="metrics hr-tiles">
          {figures(now).map(({ path, label, value, note, Icon }, i) => (
            <button className={'metric m' + i} key={label} onClick={() => router.push(path)}>
              <div>
                <span className="metric-icon">
                  <Icon size={17} />
                </span>
                {label}
              </div>
              <div>
                <b>{value}</b>
              </div>
              <small>{note}</small>
            </button>
          ))}
        </div>
      )}
      {now && (
        <section className="panel hr-list" aria-labelledby="hr-tasks">
          <h2 id="hr-tasks">To do</h2>
          {waiting.map((task) => (
            <button key={task.title} onClick={() => router.push(task.path)}>
              <span>
                <b>{task.title}</b>
                <small>{task.detail}</small>
              </span>
              <ArrowRight size={16} />
            </button>
          ))}
          {!waiting.length && (
            <p>
              <CheckCheck size={17} /> Nothing is waiting for you.
            </p>
          )}
          {!!now.away?.length && <p>On leave today: {now.away.join(', ')}</p>}
        </section>
      )}
    </AppHome>
  )
}
