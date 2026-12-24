'use client'
import {
  ArrowRight,
  CheckCheck,
  ClipboardCheck,
  HandCoins,
  ReceiptText,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { classTitle, type ErpToday, type Workspace } from '@campus/contracts'
import { AppHome } from '@campus/workspace/AppHome'
import type { Page } from '@campus/workspace/layouts/navigation'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { exactMoney, money, pretty } from '@campus/workspace/lib/format'
import './today.css'

type Task = { page: Page; title: string; detail: string }
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// Work that waits for this person, most pressing first. A finished part leaves no line behind.
function tasks(now: ErpToday, data: Workspace): Task[] {
  const { attendance, money: fees } = now
  const list: (Task | false | undefined)[] = [
    attendance &&
      !attendance.closed &&
      attendance.unmarked.length > 0 && {
        page: 'Attendance',
        title: `${count(attendance.unmarked.length, 'section has', 'sections have')} no attendance today`,
        detail:
          attendance.unmarked
            .slice(0, 4)
            .map((s) => `${classTitle(s.grade)} ${s.name}`)
            .join(', ') +
          (attendance.unmarked.length > 4 ? ` and ${attendance.unmarked.length - 4} more` : ''),
      },
    !!now.messages && {
      page: 'Family messages',
      title: count(now.messages, 'family message to read', 'family messages to read'),
      detail: 'Parents see your reply in their portal and phone app.',
    },
    !!now.leave && {
      page: 'Attendance',
      title: count(now.leave, 'leave request to decide', 'leave requests to decide'),
      detail: 'Open the Leave tab to approve or refuse.',
    },
    !!now.unplaced && {
      page: 'Students',
      title: `${count(now.unplaced, 'student has', 'students have')} no section`,
      detail: 'They are missing from registers and exams until they are placed.',
    },
    !!fees?.overdue && {
      page: 'Fee billing',
      title: `${exactMoney(fees.overdue)} in fees is overdue`,
      detail: 'The Collections tab lists the families to call.',
    },
    !!fees?.handOver && {
      page: 'Uniforms and books',
      title: `${count(fees.handOver, 'order', 'orders')} to hand over`,
      detail: 'Uniforms or books are billed and not yet given out.',
    },
    !!fees?.lowStock && {
      page: 'Stock',
      title: `${count(fees.lowStock, 'stock item is', 'stock items are')} running low`,
      detail: 'At or below the level where you reorder.',
    },
    !!fees?.supplierOverdue && {
      page: 'Purchasing',
      title: `${exactMoney(fees.supplierOverdue)} owed to suppliers is overdue`,
      detail: 'Open the bills to pay them.',
    },
    data.permissions.manageAcademics &&
      !data.sections.length && {
        page: 'Students',
        title: 'Create your first class section',
        detail: 'Attendance, timetable and exams all start from sections.',
      },
    data.permissions.schoolAdmin &&
      !data.letterhead.address && {
        page: 'School profile',
        title: 'Add the school’s address',
        detail: 'It is printed on receipts, report cards and certificates.',
      },
  ]
  return list.filter((task): task is Task => !!task)
}

export function Today() {
  const { data, open, version } = useWorkspace()
  const { permissions } = data
  const { data: now, error, reload } = useQuery<ErpToday>('erp/today', version)
  const { attendance, money: fees } = now ?? {}
  const daily = permissions.roster || permissions.fees
  const waiting = now ? tasks(now, data) : []
  const tiles: (
    { page: Page; label: string; value: string; note: string; Icon: LucideIcon } | false | undefined
  )[] = [
    attendance && {
      page: 'Attendance',
      label: 'In school today',
      value: attendance.closed
        ? 'Closed'
        : !attendance.marked
          ? '–'
          : attendance.unmarked.length
            ? String(attendance.present) // A share of only some sections would mislead.
            : Math.round((attendance.present / attendance.marked) * 100) + '%',
      note:
        attendance.closed ??
        (attendance.unmarked.length
          ? `Of ${attendance.marked} marked. ${count(attendance.unmarked.length, 'section', 'sections')} still to mark`
          : `${attendance.present} of ${count(attendance.marked, 'student', 'students')}`),
      Icon: ClipboardCheck,
    },
    now &&
      permissions.roster && {
        page: 'Students',
        label: 'Students in sections',
        value: String(data.sections.reduce((sum, s) => sum + s.enrolled - s.archived, 0)),
        note: count(data.sections.length, 'section', 'sections') + ' in all years',
        Icon: UsersRound,
      },
    fees && {
      page: 'Fee billing',
      label: 'Received today',
      value: money(fees.collected),
      note: 'Fee payments, all methods',
      Icon: HandCoins,
    },
    fees && {
      page: 'Fee billing',
      label: 'Fees outstanding',
      value: money(fees.outstanding),
      note: fees.overdue ? money(fees.overdue) + ' is overdue' : 'Nothing is overdue',
      Icon: ReceiptText,
    },
  ]
  return (
    <AppHome app="ERP" title="School operations" links={!daily}>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {daily && now && (
        <>
          <div className="metrics today-tiles">
            {tiles
              .filter((tile) => !!tile)
              .map(({ page, label, value, note, Icon }, i) => (
                <button className={'metric m' + i} key={label} onClick={() => open(page)}>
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
          <div className="today-panels">
            <section className="panel today-list" aria-labelledby="today-tasks">
              <h2 id="today-tasks">To do</h2>
              {waiting.map((task) => (
                <button key={task.title} onClick={() => open(task.page)}>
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
            </section>
            {permissions.roster && (
              <section className="panel today-list" aria-labelledby="today-exams">
                <h2 id="today-exams">Exams in the next two weeks</h2>
                {now.papers?.map((paper) => (
                  <button key={paper.id} onClick={() => open('Exams')}>
                    <span>
                      <b>
                        {paper.subject} · {classTitle(paper.grade)}
                      </b>
                      <small>
                        {pretty(paper.held)} at {paper.starts} · {paper.exam}
                      </small>
                    </span>
                    <ArrowRight size={16} />
                  </button>
                ))}
                {!now.papers?.length && <p>No exam papers are planned.</p>}
              </section>
            )}
          </div>
        </>
      )}
    </AppHome>
  )
}
