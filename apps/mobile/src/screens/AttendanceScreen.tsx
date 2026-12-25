import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import type { FamilyLeave, FamilyLeavesCommand } from '@campus/contracts'
import { request } from '@campus/api-client'
import { listed } from '@campus/workspace/lib/child'
import { color } from '../theme'
import { Button, Field, Heading, Note, Press, Small, TextButton, Txt } from './basics'
import { Month, daysOf, monthName } from './Month'
import { classOf, firstName, longDay, shortDay, span, usePhone } from './phone'
import { Sheet } from './Sheet'
import { useToken } from './store'
import {
  Card,
  Chips,
  Done,
  Icon,
  List,
  Pill,
  Problem,
  Row,
  Screen,
  Ticks,
  useAction,
  type Tone,
} from './ui'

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
  const total = (status: string) =>
    String(record.attendance.filter((x) => x.status === status).length)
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
  const stats: [string, string, string][] = [
    ['Present', total('Present'), color.green],
    ['Late', total('Late'), color.warn],
    ['Absent', total('Absent'), color.bad],
    ['Attended', record.percent === null ? '–' : record.percent + '%', color.green],
  ]
  return (
    <Screen
      title="Attendance"
      perChild
      sub={(parent ? firstName(child.name) + ', ' : '') + classOf(child) + ', this year'}
    >
      <Card label="This year">
        <View style={{ flexDirection: 'row' }}>
          {stats.map(([label, value, tone]) => (
            <View key={label} accessible style={{ flex: 1, alignItems: 'center' }}>
              <Txt size={24} weight={800} tone={tone}>
                {value}
              </Txt>
              <Small maxFontSizeMultiplier={1.3}>{label}</Small>
            </View>
          ))}
        </View>
      </Card>
      <Calendar />
      <Card title="Leave">
        <Problem>{problem}</Problem>
        {record.leave.length ? (
          <List>
            {record.leave.map((x) => (
              <Row
                key={x.id}
                start={<Icon name="leave" />}
                title={x.reason}
                sub={span(x.from, x.to)}
                end={<Pill tone={states[x.status]}>{x.status}</Pill>}
              >
                {canAsk && x.mine && x.status === 'Pending' && (
                  <TextButton
                    disabled={busy}
                    aria-label={'Cancel leave from ' + shortDay(x.from)}
                    onPress={() => void cancel(x)}
                  >
                    Cancel request
                  </TextButton>
                )}
              </Row>
            ))}
          </List>
        ) : (
          <Note>No leave asked for this year.</Note>
        )}
        {canAsk && (
          <Button style={{ marginTop: 8 }} onPress={() => setAsking(true)}>
            Ask for leave
          </Button>
        )}
      </Card>
      {asking && <LeaveSheet close={() => setAsking(false)} />}
    </Screen>
  )
}

const looks: Record<string, { back: string; text: string }> = {
  Present: { back: '#d5f0e3', text: color.green },
  Absent: { back: color.bad, text: color.white },
  Late: { back: '#f8c650', text: '#3d2a00' },
  'Half day': { back: '#d5f0e3', text: '#3d2a00' },
  Leave: { back: '#dfe5f1', text: color.text },
  Holiday: { back: color.white, text: color.muted },
}
function Mark({ mark, size, day }: { mark?: string; size: number; day?: string }) {
  const look = looks[mark ?? '']
  return (
    <View
      style={[
        styles.mark,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: look?.back },
        // A dashed edge, so that leave does not depend on its colour alone.
        mark === 'Leave' && { borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.muted },
        mark === 'Holiday' && { borderWidth: 1.5, borderColor: '#b9c3d6' },
      ]}
    >
      {mark === 'Half day' && (
        <LinearGradient
          colors={['#d5f0e3', '#d5f0e3', '#f8d98c', '#f8d98c']}
          locations={[0, 0.5, 0.5, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      {day && (
        <Txt size={14.5} weight={600} tone={look?.text ?? color.muted} maxFontSizeMultiplier={1.1}>
          {day}
        </Txt>
      )}
    </View>
  )
}

function Calendar() {
  const { record, today } = usePhone()
  const [month, setMonth] = useState(today.slice(0, 7))
  const marks = new Map(record.attendance.map((x) => [x.day, x.status as string]))
  const holidays = new Map(record.holidays.map((x) => [x.day, x.name]))
  const known = [...marks.keys(), ...holidays.keys(), today].map((x) => x.slice(0, 7)).sort()
  const closed = daysOf(month).filter((x) => holidays.has(x))
  return (
    <Card label={'Attendance in ' + monthName(month)}>
      <Month month={month} setMonth={setMonth} first={known[0]} last={known[known.length - 1]}>
        {(day) => {
          const mark = marks.get(day) ?? (holidays.has(day) ? 'Holiday' : undefined)
          return (
            <View
              accessible
              aria-label={longDay(day) + (mark ? ', ' + mark : '')}
              style={[styles.day, day === today && { borderColor: color.green }]}
            >
              <Mark mark={mark} size={36} day={String(Number(day.slice(8)))} />
            </View>
          )
        }}
      </Month>
      <View style={styles.legend}>
        {Object.keys(looks).map((x) => (
          <View key={x} style={styles.key}>
            <Mark mark={x} size={12} />
            <Small size={12.5}>{x}</Small>
          </View>
        ))}
      </View>
      {closed.length > 0 && (
        <View style={styles.closed}>
          {closed.map((day) => (
            <Txt key={day} size={14}>
              <Txt size={14} weight={700}>
                {shortDay(day)}
              </Txt>{' '}
              {holidays.get(day)}
            </Txt>
          ))}
        </View>
      )}
    </Card>
  )
}

function LeaveSheet({ close }: { close: () => void }) {
  const { family, child, today, refresh } = usePhone()
  const token = useToken()
  // Reusing the IDs on a retry stops a lost response from asking twice.
  const [ids] = useState(() => new Map(family.children.map((x) => [x.id, crypto.randomUUID()])))
  const able = family.children.filter((x) => x.active && x.section !== null)
  const [away, setAway] = useState([child.id])
  const names = listed(able.filter((x) => away.includes(x.id)).map((x) => firstName(x.name)))
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [picking, setPicking] = useState<'from' | 'to'>()
  const [reason, setReason] = useState('')
  const [sent, setSent] = useState(false)
  const { busy, problem, setProblem, run } = useAction()
  const send = () => {
    if (!away.length) return setProblem('Choose who is away.')
    if (reason.trim().length < 3) return setProblem('Enter the reason, in 3 letters or more.')
    void run(async () => {
      await request('portal/leave', token, {
        children: away.map((studentId) => ({ studentId, id: ids.get(studentId)! })),
        from,
        to,
        reason: reason.trim(),
      } satisfies FamilyLeavesCommand)
      setSent(true)
      await refresh()
    })
  }
  const pick = (day: string) => {
    if (picking === 'from') {
      setFrom(day)
      if (to < day) setTo(day)
    } else setTo(day)
    setPicking(undefined)
  }
  return (
    <Sheet
      label="Ask for leave"
      close={close}
      busy={busy}
      unsaved={!sent && !!reason.trim() && 'this request'}
    >
      {(dismiss) =>
        sent ? (
          <>
            <Done title="Leave asked for">
              {able.length > 1 && names + ', '}
              {span(from, to)}. You get an alert when the school decides.
            </Done>
            <Button onPress={() => dismiss()}>Done</Button>
          </>
        ) : (
          <>
            <Heading size={22} weight={800}>
              {'Leave for ' + (names || '…')}
            </Heading>
            {able.length > 1 && (
              <Ticks
                label="Who is away"
                options={able.map((x) => ({ value: x.id, label: firstName(x.name) }))}
                values={away}
                change={setAway}
              />
            )}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <DayField
                label="First day"
                day={from}
                open={picking === 'from'}
                press={() => setPicking(picking === 'from' ? undefined : 'from')}
              />
              <DayField
                label="Last day"
                day={to}
                open={picking === 'to'}
                press={() => setPicking(picking === 'to' ? undefined : 'to')}
              />
            </View>
            {picking && (
              <DayPicker
                key={picking}
                value={picking === 'from' ? from : to}
                first={picking === 'to' ? from : undefined}
                pick={pick}
              />
            )}
            <Field label="Reason" maxLength={200} value={reason} onChangeText={setReason} />
            <Chips
              value={reason}
              choose={setReason}
              options={['Not well', 'Family function', 'Travelling'].map((x) => ({
                value: x,
                label: x,
              }))}
            />
            <Problem>{problem}</Problem>
            <Button disabled={busy} onPress={send}>
              {busy ? 'Sending…' : 'Send request'}
            </Button>
          </>
        )
      }
    </Sheet>
  )
}

function DayField({
  label,
  day,
  open,
  press,
}: {
  label: string
  day: string
  open: boolean
  press: () => void
}) {
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <Txt size={13.5} weight={600} tone={color.muted}>
        {label}
      </Txt>
      <Press
        fade
        aria-label={`${label}, ${longDay(day)}`}
        state={{ expanded: open }}
        onPress={press}
        style={[styles.field, open && { borderColor: color.green }]}
      >
        <Txt size={16} weight={500}>
          {shortDay(day)}
        </Txt>
      </Press>
    </View>
  )
}
function DayPicker({
  value,
  first,
  pick,
}: {
  value: string
  first?: string
  pick: (day: string) => void
}) {
  const [month, setMonth] = useState(value.slice(0, 7))
  const { today } = usePhone()
  const year = Number(today.slice(0, 4))
  return (
    <View style={styles.picker}>
      <Month month={month} setMonth={setMonth} first={year - 1 + '-01'} last={year + 1 + '-12'}>
        {(day) => {
          const on = day === value
          return (
            <Press
              aria-label={longDay(day)}
              state={{ selected: on }}
              disabled={!!first && day < first}
              onPress={() => pick(day)}
              style={[styles.pick, on && { backgroundColor: color.green }]}
            >
              <Txt size={14.5} weight={600} tone={on ? color.white : color.text}>
                {Number(day.slice(8))}
              </Txt>
            </Press>
          )
        }}
      </Month>
    </View>
  )
}

const styles = StyleSheet.create({
  mark: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  day: { padding: 1, borderWidth: 2, borderColor: 'transparent', borderRadius: 21 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6, columnGap: 14 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  closed: { gap: 2, paddingTop: 12, borderTopWidth: 1, borderTopColor: color.line },
  field: {
    minHeight: 50,
    paddingHorizontal: 15,
    justifyContent: 'flex-start',
    borderWidth: 1,
    borderColor: color.field,
    borderRadius: 18,
  },
  picker: { padding: 12, borderRadius: 22, backgroundColor: color.soft },
  pick: { width: 40, height: 40, borderRadius: 20 },
})
