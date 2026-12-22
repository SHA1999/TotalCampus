import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { FamilyLeave, FamilyLeaveCommand } from '@campus/contracts'
import { request } from '@campus/api-client'
import { addDays } from '@campus/workspace/lib/lectures'
import { classOf, firstName, longDay, shortDay, span, usePhone } from './phone'
import { useToken } from './store'
import { Card, Done, Icon, Pill, Problem, Row, Screen, Sheet, useAction, type Tone } from './ui'

const months = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
})
const monthName = (month: string) => months.format(new Date(month + '-01T00:00:00Z'))
const turn = (month: string, by: number) => {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + by)
  return date.toISOString().slice(0, 7)
}
const states: Record<FamilyLeave['status'], Tone> = {
  Pending: 'warn',
  Approved: 'good',
  Rejected: 'bad',
  Cancelled: 'quiet',
}

export function AttendanceScreen() {
  const { child, parent, record, refresh, toast } = usePhone()
  const token = useToken()
  const [asking, setAsking] = useState(false)
  const { busy, problem, run } = useAction()
  const total = (status: string) => record.attendance.filter((x) => x.status === status).length
  // Students can read their record. Only a guardian asks for leave.
  const canAsk = parent && child.active && child.section !== null
  const cancel = (leave: FamilyLeave) =>
    run(async () => {
      await request(`portal/students/${child.id}/leave/${leave.id}/cancel`, token, {
        version: leave.version,
      })
      await refresh()
      toast('Request cancelled')
    })
  return (
    <Screen
      title="Attendance"
      sub={(parent ? firstName(child.name) + ', ' : '') + classOf(child) + ', this year'}
    >
      <Card label="This year">
        <dl className="m-stats">
          <div>
            <dt>Present</dt>
            <dd>{total('Present')}</dd>
          </div>
          <div data-tone="warn">
            <dt>Late</dt>
            <dd>{total('Late')}</dd>
          </div>
          <div data-tone="bad">
            <dt>Absent</dt>
            <dd>{total('Absent')}</dd>
          </div>
          <div>
            <dt>Attended</dt>
            <dd>{record.percent === null ? '–' : record.percent + '%'}</dd>
          </div>
        </dl>
      </Card>
      <Calendar />
      <Card title="Leave">
        <Problem>{problem}</Problem>
        {record.leave.length ? (
          <ul className="m-list">
            {record.leave.map((x) => (
              <Row
                key={x.id}
                start={<Icon name="leave" />}
                title={x.reason}
                sub={span(x.from, x.to)}
                end={<Pill tone={states[x.status]}>{x.status}</Pill>}
              >
                {canAsk && x.mine && x.status === 'Pending' && (
                  <button
                    className="m-link"
                    disabled={busy}
                    aria-label={'Cancel leave from ' + shortDay(x.from)}
                    onClick={() => void cancel(x)}
                  >
                    Cancel request
                  </button>
                )}
              </Row>
            ))}
          </ul>
        ) : (
          <p className="m-note">No leave asked for this year.</p>
        )}
        {canAsk && (
          <button className="m-button" onClick={() => setAsking(true)}>
            Ask for leave
          </button>
        )}
      </Card>
      {asking && <LeaveSheet close={() => setAsking(false)} />}
    </Screen>
  )
}

function Calendar() {
  const { record, today } = usePhone()
  const now = today.slice(0, 7)
  const [month, setMonth] = useState(now)
  const marks = new Map(record.attendance.map((x) => [x.day, x.status]))
  const holidays = new Map(record.holidays.map((x) => [x.day, x.name]))
  const first = month + '-01'
  const lead = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7
  const days: string[] = []
  for (let day = first; day.startsWith(month); day = addDays(day, 1)) days.push(day)
  const known = [...marks.keys(), ...holidays.keys(), today].map((x) => x.slice(0, 7)).sort()
  const closed = days.filter((x) => holidays.has(x))
  return (
    <Card
      title={monthName(month)}
      aside={
        <span className="m-turn">
          <button
            className="m-round soft"
            aria-label="Previous month"
            disabled={month <= known[0]}
            onClick={() => setMonth(turn(month, -1))}
          >
            <ChevronLeft size={19} aria-hidden />
          </button>
          <button
            className="m-round soft"
            aria-label="Next month"
            disabled={month >= known[known.length - 1]}
            onClick={() => setMonth(turn(month, 1))}
          >
            <ChevronRight size={19} aria-hidden />
          </button>
        </span>
      }
    >
      <div className="m-calendar" aria-hidden>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => (
          <small key={x}>{x}</small>
        ))}
      </div>
      <ol className="m-calendar" aria-label={'Attendance in ' + monthName(month)}>
        {days.map((day, i) => {
          const mark = marks.get(day) ?? (holidays.has(day) ? 'Holiday' : undefined)
          return (
            <li
              key={day}
              data-mark={mark}
              data-today={day === today}
              style={i ? undefined : { gridColumnStart: lead + 1 }}
              aria-label={longDay(day) + (mark ? ', ' + mark : '')}
            >
              {i + 1}
            </li>
          )
        })}
      </ol>
      <p className="m-legend">
        {['Present', 'Late', 'Half day', 'Absent', 'Leave', 'Holiday'].map((x) => (
          <span key={x}>
            <i data-mark={x} />
            {x}
          </span>
        ))}
      </p>
      {closed.length > 0 && (
        <ul className="m-closed">
          {closed.map((day) => (
            <li key={day}>
              <strong>{shortDay(day)}</strong> {holidays.get(day)}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function LeaveSheet({ close }: { close: () => void }) {
  const { child, today, refresh } = usePhone()
  const token = useToken()
  // Reusing the ID on a retry stops a lost response from asking twice.
  const [id] = useState(() => crypto.randomUUID())
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [reason, setReason] = useState('')
  const [sent, setSent] = useState(false)
  const { busy, problem, run } = useAction()
  return (
    <Sheet label="Ask for leave" close={close} busy={busy}>
      {(dismiss) =>
        sent ? (
          <>
            <Done title="Leave asked for">
              {span(from, to)}. You get an alert when the school decides.
            </Done>
            <button className="m-button" onClick={dismiss}>
              Done
            </button>
          </>
        ) : (
          <form
            className="m-form"
            onSubmit={(event) => {
              event.preventDefault()
              void run(async () => {
                await request(`portal/students/${child.id}/leave`, token, {
                  id,
                  from,
                  to,
                  reason,
                } satisfies FamilyLeaveCommand)
                setSent(true)
                await refresh()
              })
            }}
          >
            <h2>Leave for {firstName(child.name)}</h2>
            <div className="m-pair">
              <label>
                First day
                <input
                  type="date"
                  required
                  value={from}
                  onChange={(event) => {
                    setFrom(event.target.value)
                    if (to < event.target.value) setTo(event.target.value)
                  }}
                />
              </label>
              <label>
                Last day
                <input
                  type="date"
                  required
                  min={from}
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                />
              </label>
            </div>
            <label>
              Reason
              <input
                required
                minLength={3}
                maxLength={200}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <div className="m-chips">
              {['Not well', 'Family function', 'Travelling'].map((x) => (
                <button
                  key={x}
                  type="button"
                  aria-pressed={reason === x}
                  onClick={() => setReason(x)}
                >
                  {x}
                </button>
              ))}
            </div>
            <Problem>{problem}</Problem>
            <button className="m-button" disabled={busy}>
              {busy ? 'Sending…' : 'Send request'}
            </button>
          </form>
        )
      }
    </Sheet>
  )
}
