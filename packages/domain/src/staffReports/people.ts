import {
  reminderDays,
  type ReportCell,
  type ReportColumn,
  type ReportTable,
  type StaffReport,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { listBranches } from '../branches'
import { fiscalLabel } from '../ledger'
import { daysIn, firstDay } from '../payroll'
import { leaveTypes, usedLeave } from '../staff'
import { endingDocuments } from '../staffRecords'
import { academicYear } from '../timetable'

export type Scope = { today: string; month: string; year: number; branch: string | null }
export type Body = Pick<StaffReport, 'figures' | 'tables' | 'notes'>

const sum = (rows: Record<string, unknown>[], key: string) =>
  rows.reduce((total, row) => total + Number(row[key]), 0)
export const oneDecimal = (n: number) => String(Math.round(n * 10) / 10)
export function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>()
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item])
  return groups
}
const share = (part: number, whole: number) =>
  whole ? oneDecimal((part / whole) * 100) + '%' : '–'
export const atBranch = (branch: string | null) =>
  sql`(${branch}::uuid IS NULL OR e.branch_id=${branch})`
const workingOn = (day: string) =>
  sql`e.joined<=${day} AND (e.left_on IS NULL OR e.left_on>=${day})`

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

export async function strength(tx: Tx, { today, branch }: Scope): Promise<Body> {
  const { rows: staff } =
    await tx.execute(sql`SELECT e.department,e.category,e.employment,e.branch_id
    FROM campus.employees e WHERE ${workingOn(today)} AND ${atBranch(branch)}`)
  const { rows: pupils } = await tx.execute(
    sql`SELECT branch_id,students FROM campus.students_by_branch()
      WHERE ${branch}::uuid IS NULL OR branch_id=${branch}`,
  )
  const branches = await listBranches(tx)
  const of = (rows: typeof staff, category: string | null) =>
    rows.filter((row) => row.category === category).length
  const group = (key: string, name: (value: unknown) => string) =>
    [...groupBy(staff, (row) => name(row[key]))].sort(
      ([a, x], [b, y]) => y.length - x.length || a.localeCompare(b),
    )
  const line = (rows: typeof staff): ReportCell[] => [
    of(rows, 'Teaching'),
    of(rows, 'Non-teaching'),
    of(rows, null),
    rows.length,
  ]
  const kinds: ReportColumn[] = ['Teaching', 'Non-teaching', 'Not set', 'Staff'].map((label) => ({
    label,
    kind: 'number',
  }))
  const empty = 'Nobody works here yet.'
  const teachers = of(staff, 'Teaching')
  const students = sum(pupils, 'students')
  const tables: ReportTable[] = [
    {
      title: 'By department',
      columns: [{ label: 'Department' }, ...kinds],
      rows: group('department', String).map(([name, rows]) => ({ cells: [name, ...line(rows)] })),
      total: ['Total', ...line(staff)],
      empty,
    },
    {
      title: 'By employment type',
      columns: [{ label: 'Employment type' }, ...kinds],
      rows: group('employment', (x) => String(x ?? 'Not set')).map(([name, rows]) => ({
        cells: [name, ...line(rows)],
      })),
      empty,
    },
  ]
  if (branches.length > 1 && !branch) {
    const places = [...branches.filter((b) => b.mine), { id: null, name: 'Whole school' }]
    tables.push({
      title: 'By branch',
      columns: [
        { label: 'Branch' },
        ...kinds,
        { label: 'Students', kind: 'number' },
        { label: 'Students per teacher', kind: 'number' },
      ],
      rows: places.flatMap(({ id, name }) => {
        const rows = staff.filter((row) => row.branch_id === id)
        const count = sum(
          pupils.filter((p) => p.branch_id === id),
          'students',
        )
        const here = of(rows, 'Teaching')
        if (!rows.length && !count) return []
        return [
          { cells: [name, ...line(rows), count, here ? Number(oneDecimal(count / here)) : null] },
        ]
      }),
      empty,
    })
  }
  const unset = staff.filter((row) => !row.category || !row.employment).length
  return {
    figures: [
      { label: 'Working today', value: String(staff.length) },
      {
        label: 'Teaching staff',
        value: String(teachers),
        note: share(teachers, staff.length) + ' of staff',
      },
      { label: 'Non-teaching staff', value: String(of(staff, 'Non-teaching')) },
      {
        label: 'Students per teacher',
        value: teachers ? oneDecimal(students / teachers) : '–',
        note: `${students} students in classes`,
      },
    ],
    tables,
    notes: unset
      ? [
          `${unset} staff ${unset === 1 ? 'record has' : 'records have'} no category or employment type. Set them in Staff for exact figures.`,
        ]
      : [],
  }
}

const letters: Record<string, string> = {
  Present: 'P',
  Late: 'LT',
  Absent: 'A',
  'Half day': 'H',
  Leave: 'L',
}

async function monthMarks(tx: Tx, { month, branch }: Scope) {
  const first = firstDay(month)
  const last = `${month}-${daysIn(month)}`
  const { rows } =
    await tx.execute(sql`SELECT e.id,e.name,e.code,e.department,e.joined::text,e.left_on::text AS "left",
      coalesce((SELECT jsonb_object_agg(extract(day FROM m.day)::int,m.status) FROM campus.staff_marks m
        WHERE (m.school_id,m.employee_id)=(e.school_id,e.id) AND m.day BETWEEN ${first} AND ${last}),'{}') AS marks
    FROM campus.employees e WHERE e.joined<=${last} AND (e.left_on IS NULL OR e.left_on>=${first}) AND ${atBranch(branch)}
    ORDER BY e.name,e.id`)
  return rows as {
    id: string
    name: string
    code: string
    department: string
    joined: string
    left: string | null
    marks: Record<string, string>
  }[]
}
const tally = (marks: Record<string, string>, status: string) =>
  Object.values(marks).filter((x) => x === status).length

export async function register(tx: Tx, scope: Scope): Promise<Body> {
  const { month, today } = scope
  const staff = await monthMarks(tx, scope)
  const days = Array.from({ length: daysIn(month) }, (_, i) => i + 1)
  const { rows: open } = await tx.execute(
    sql`SELECT extract(day FROM day)::int AS day FROM campus.work_days(${firstDay(month)},${`${month}-${daysIn(month)}`})`,
  )
  const works = new Set(open.map((row) => Number(row.day)))
  const date = (day: number) => `${month}-${String(day).padStart(2, '0')}`
  let unmarked = 0
  const rows = staff.map((s) => ({
    person: s.id,
    cells: [
      s.name,
      s.code,
      ...days.map((day): ReportCell => {
        const mark = s.marks[day]
        if (mark) return letters[mark]
        if (!works.has(day) || date(day) < s.joined || (s.left && date(day) > s.left)) return '–'
        if (date(day) <= today) unmarked++
        return null
      }),
      ...Object.keys(letters).map((status) => tally(s.marks, status)),
    ],
  }))
  return {
    figures: [
      { label: 'School days', value: String(works.size) },
      { label: 'Staff', value: String(staff.length) },
      { label: 'Days not marked', value: String(unmarked), note: 'Up to today' },
    ],
    tables: [
      {
        title: 'Register',
        columns: [
          { label: 'Name' },
          { label: 'Staff number' },
          ...days.map((day): ReportColumn => ({ label: String(day), kind: 'mark' })),
          ...Object.keys(letters).map((label): ReportColumn => ({ label, kind: 'number' })),
        ],
        rows,
        empty: 'Nobody worked here in this month.',
      },
    ],
    notes: [
      'P present, LT late, A absent, H half day, L leave. A dash is a day without school or outside the person’s dates, and an empty box is not marked.',
    ],
  }
}

export async function absence(tx: Tx, scope: Scope): Promise<Body> {
  const staff = (await monthMarks(tx, scope)).map((s) => {
    const n = (status: string) => tally(s.marks, status)
    return {
      ...s,
      marked: Object.keys(s.marks).length,
      absent: n('Absent'),
      half: n('Half day'),
      late: n('Late'),
      leave: n('Leave'),
      worked: n('Present') + n('Late') + n('Half day') / 2,
    }
  })
  const missed = staff
    .filter((s) => s.absent || s.half || s.late || s.leave)
    .sort((a, b) => b.absent + b.half / 2 - (a.absent + a.half / 2) || b.late - a.late)
  return {
    figures: [
      {
        label: 'Attendance',
        value: share(sum(staff, 'worked'), sum(staff, 'marked')),
        note: 'Of all marked days',
      },
      { label: 'Days absent', value: String(sum(staff, 'absent')) },
      { label: 'Late arrivals', value: String(sum(staff, 'late')) },
      { label: 'Days on leave', value: String(sum(staff, 'leave')) },
    ],
    tables: [
      {
        title: 'By person',
        columns: [
          { label: 'Name' },
          { label: 'Department' },
          { label: 'Absent', kind: 'number' },
          { label: 'Half days', kind: 'number' },
          { label: 'Late', kind: 'number' },
          { label: 'On leave', kind: 'number' },
          { label: 'Days marked', kind: 'number' },
          { label: 'Attendance', kind: 'number' },
        ],
        rows: missed.map((s) => ({
          person: s.id,
          note: s.code,
          cells: [
            s.name,
            s.department,
            s.absent,
            s.half,
            s.late,
            s.leave,
            s.marked,
            share(s.worked, s.marked),
          ],
        })),
        empty: 'Nobody was absent or late in this month.',
      },
    ],
    notes: ['A half day counts as half a day at work. Late arrivals count as a full day.'],
  }
}

export async function leave(tx: Tx, { today, year, branch }: Scope): Promise<Body> {
  const used = await usedLeave(tx, year)
  const types = (await leaveTypes(tx)).filter(
    (t) => t.active || used.some((u) => u.typeId === t.id),
  )
  const { rows: staff } =
    await tx.execute(sql`SELECT e.id,e.name,e.code,e.department FROM campus.employees e
    WHERE e.joined<${`${year + 1}-04-01`} AND (e.left_on IS NULL OR e.left_on>=greatest(least(${today}::date,${`${year + 1}-03-31`}::date),${`${year}-04-01`}::date))
      AND ${atBranch(branch)} ORDER BY e.name,e.id`)
  const taken = (person: unknown, type: unknown) =>
    Number(used.find((u) => u.employeeId === person && u.typeId === type)?.days ?? 0)
  return {
    figures: [],
    tables: [
      {
        title: `Leave in ${fiscalLabel(year)}`,
        columns: [
          { label: 'Name' },
          { label: 'Department' },
          ...types.flatMap((t): ReportColumn[] => [
            { label: `${t.name} taken`, kind: 'number' },
            ...(t.days === null
              ? []
              : [{ label: `${t.name} left`, kind: 'number' } satisfies ReportColumn]),
          ]),
        ],
        rows: staff.map((s) => ({
          person: String(s.id),
          note: String(s.code),
          cells: [
            String(s.name),
            String(s.department),
            ...types.flatMap((t) => {
              const days = taken(s.id, t.id)
              return t.days === null ? [days] : [days, Number(t.days) - days]
            }),
          ],
        })),
        empty: 'Nobody worked here in this year.',
      },
    ],
    notes: [
      'The leave year runs from April to March. Requests that still wait for an answer count as taken.',
    ],
  }
}

export async function movement(tx: Tx, { today, year, branch }: Scope): Promise<Body> {
  const first = `${year}-04-01`
  const end = `${year + 1}-03-31`
  const last = end < today ? end : today
  const { rows } =
    await tx.execute(sql`SELECT e.id,e.name,e.code,e.designation,e.department,e.joined::text,e.left_on::text AS "left",
      e.joined BETWEEN ${first} AND ${last} AS new,coalesce(e.left_on BETWEEN ${first} AND ${last},false) AS gone,
      e.joined<${first} AS before
    FROM campus.employees e WHERE e.joined<=${last} AND (e.left_on IS NULL OR e.left_on>=${first}) AND ${atBranch(branch)}
    ORDER BY e.name,e.id`)
  const joined = rows.filter((r) => r.new)
  const gone = rows.filter((r) => r.gone)
  const before = rows.filter((r) => r.before).length
  const after = before + joined.length - gone.length
  const average = (before + after) / 2
  const list = (title: string, people: typeof rows, date: 'joined' | 'left', empty: string) => ({
    title,
    columns: [
      { label: 'Name' },
      { label: 'Role' },
      { label: 'Department' },
      { label: date === 'joined' ? 'Joined' : 'Last day', kind: 'date' as const },
    ],
    rows: [...people]
      .sort((a, b) => String(b[date]).localeCompare(String(a[date])))
      .map((p) => ({
        person: String(p.id),
        note: String(p.code),
        cells: [p.name, p.designation, p.department, p[date]] as string[],
      })),
    empty,
  })
  return {
    figures: [
      { label: 'At the start', value: String(before), note: '1 April ' + year },
      { label: 'Joined', value: String(joined.length) },
      { label: 'Left', value: String(gone.length) },
      {
        label: 'Attrition',
        value: average > 0 ? share(gone.length, average) : '–',
        note: `${after} people now or at the end`,
      },
    ],
    tables: [
      list('Joiners', joined, 'joined', 'Nobody joined in this year.'),
      list('Leavers', gone, 'left', 'Nobody left in this year.'),
    ],
    notes: [
      'Attrition is the people who left, divided by the average of the staff at the start and at the end. An unfinished year is counted up to today.',
    ],
  }
}

export async function probation(tx: Tx, { today, branch }: Scope): Promise<Body> {
  const { rows } =
    await tx.execute(sql`SELECT e.id,e.name,e.code,e.designation,e.department,e.joined::text,e.probation_ends::text AS ends,
      (e.probation_ends-${today}::date)::int AS days,campus.manager_name(e.id) AS manager
    FROM campus.employees e WHERE ${workingOn(today)} AND e.probation_ends IS NOT NULL AND e.confirmed_on IS NULL
      AND ${atBranch(branch)} ORDER BY e.probation_ends,e.name,e.id`)
  const overdue = rows.filter((r) => Number(r.days) < 0).length
  return {
    figures: [
      { label: 'On probation', value: String(rows.length) },
      {
        label: 'Ending in 30 days',
        value: String(rows.filter((r) => Number(r.days) >= 0 && Number(r.days) <= 30).length),
      },
      { label: 'Overdue', value: String(overdue), note: 'Ended without a confirmation date' },
    ],
    tables: [
      {
        title: 'Waiting for confirmation',
        columns: [
          { label: 'Name' },
          { label: 'Role' },
          { label: 'Department' },
          { label: 'Manager' },
          { label: 'Joined', kind: 'date' },
          { label: 'Probation ends', kind: 'date' },
          { label: 'Time left' },
        ],
        rows: rows.map((r) => {
          const left = Number(r.days)
          return {
            person: String(r.id),
            note: String(r.code),
            cells: [
              ...([r.name, r.designation, r.department, r.manager, r.joined, r.ends] as string[]),
              left < 0 ? `Overdue by ${days(-left)}` : left ? days(left) : 'Ends today',
            ],
          }
        }),
        empty: 'Nobody is waiting for confirmation.',
      },
    ],
    notes: ['To confirm someone, open their profile, choose Edit and enter the confirmation date.'],
  }
}

export async function workload(tx: Tx, { today, branch }: Scope): Promise<Body> {
  const year = academicYear(today)
  const { rows: loads } = await tx.execute(sql`SELECT * FROM campus.teaching_load(${year})`)
  const { rows: staff } =
    await tx.execute(sql`SELECT e.id,e.name,e.code,e.department,e.login,e.category
    FROM campus.employees e WHERE ${workingOn(today)} AND ${atBranch(branch)} ORDER BY e.name,e.id`)
  const { rows: known } = await tx.execute(
    sql`SELECT login FROM campus.employees WHERE login IS NOT NULL`,
  )
  const logins = new Set(known.map((row) => row.login))
  const teachers = staff
    .map((s) => {
      const load = loads.find((l) => l.login === s.login)
      const n = (key: string) => Number(load?.[key] ?? 0)
      return {
        id: String(s.id),
        teaches: !!load || s.category === 'Teaching',
        code: String(s.code),
        name: String(s.name),
        department: String(s.department),
        periods: n('periods'),
        counts: [n('sections'), n('subjects'), n('leads')],
      }
    })
    .filter((t) => t.teaches)
    .sort((a, b) => b.periods - a.periods)
  const periods = sum(teachers, 'periods')
  // Only somebody who sees every branch gets these, because no branch is known for them.
  const strangers = branch ? 0 : loads.filter((l) => !logins.has(l.login)).length
  return {
    figures: [
      { label: 'Teachers', value: String(teachers.length) },
      { label: 'Periods a week', value: String(periods) },
      {
        label: 'Average a teacher',
        value: teachers.length ? oneDecimal(periods / teachers.length) : '–',
        note: 'Periods a week',
      },
      {
        label: 'Without periods',
        value: String(teachers.filter((t) => !t.periods).length),
      },
    ],
    tables: [
      {
        title: `Timetable of ${fiscalLabel(year)}`,
        columns: [
          { label: 'Name' },
          { label: 'Department' },
          { label: 'Periods a week', kind: 'number' },
          { label: 'Sections', kind: 'number' },
          { label: 'Subjects', kind: 'number' },
          { label: 'Class teacher of', kind: 'number' },
        ],
        rows: teachers.map((t) => ({
          person: t.id,
          note: t.code,
          cells: [t.name, t.department, t.periods, ...t.counts],
        })),
        empty: 'No teachers yet. Set the category to Teaching, or give periods in the timetable.',
      },
    ],
    notes: strangers
      ? [
          `${strangers} timetable ${strangers === 1 ? 'teacher has' : 'teachers have'} no linked staff record and ${strangers === 1 ? 'is' : 'are'} left out. Link the sign-in in Staff.`,
        ]
      : [],
  }
}

// Everything that ends within three months, so that there is time to renew it.
export async function documents(tx: Tx, { today, branch }: Scope): Promise<Body> {
  const { rows } =
    await tx.execute(sql`SELECT e.id,e.name,e.code,e.designation,d.kind,d.title,d.ends::text,
      (d.ends-${today}::date)::int AS days
    FROM ${endingDocuments(today, 90)} AND ${atBranch(branch)} ORDER BY d.ends,e.name,d.id`)
  const { rows: without } =
    await tx.execute(sql`SELECT e.id,e.name,e.code,e.designation,e.department,e.joined::text
    FROM campus.employees e WHERE ${workingOn(today)} AND ${atBranch(branch)} AND e.employment='Contract'
      AND NOT EXISTS(SELECT FROM campus.employee_documents d WHERE (d.school_id,d.employee_id)=(e.school_id,e.id)
        AND d.kind='Employment contract' AND (d.ends IS NULL OR d.ends>=${today}))
    ORDER BY e.name,e.id`)
  const within = (from: number, to: number) =>
    String(rows.filter((r) => Number(r.days) >= from && Number(r.days) <= to).length)
  return {
    figures: [
      { label: 'Expired', value: within(-Infinity, -1) },
      { label: `Ending in ${reminderDays} days`, value: within(0, reminderDays) },
      { label: 'Ending in 90 days', value: within(0, 90) },
      { label: 'No current contract', value: String(without.length), note: 'Contract staff' },
    ],
    tables: [
      {
        title: 'Ending soon',
        columns: [
          { label: 'Name' },
          { label: 'Role' },
          { label: 'Document' },
          { label: 'Type' },
          { label: 'Ends', kind: 'date' },
          { label: 'Time left' },
        ],
        rows: rows.map((r) => {
          const left = Number(r.days)
          return {
            person: String(r.id),
            note: String(r.code),
            cells: [
              ...([r.name, r.designation, r.title, r.kind, r.ends] as string[]),
              left < 0 ? `Expired ${days(-left)} ago` : left ? days(left) : 'Ends today',
            ],
          }
        }),
        empty: 'No contract or document ends in the next 90 days.',
      },
      {
        title: 'Contract staff without a current contract',
        columns: [
          { label: 'Name' },
          { label: 'Role' },
          { label: 'Department' },
          { label: 'Joined', kind: 'date' },
        ],
        rows: without.map((r) => ({
          person: String(r.id),
          note: String(r.code),
          cells: [r.name, r.designation, r.department, r.joined] as string[],
        })),
        empty: 'Everyone on contract has a current contract on file.',
      },
    ],
    notes: ['Renewed documents and people who have left are not listed.'],
  }
}
