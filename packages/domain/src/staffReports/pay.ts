import type { Payslip, ReportCell, ReportColumn, SalaryLine } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { listBranches } from '../branches'
import { firstDay, liveRun, monthName, workOut } from '../payroll'
import { groupBy, type Body, type Scope } from './people'

const total = (slips: Payslip[], key: 'gross' | 'deductions' | 'net') =>
  slips.reduce((sum, slip) => sum + slip[key], 0)
const rupees = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(paise / 100)

// The month's payslips when it is final, and otherwise what they would be now.
async function monthSlips(tx: Tx, month: string, branch: string | null) {
  const run = await liveRun(tx, month)
  const draft = run ? undefined : await workOut(tx, month)
  // Older payslips do not say where the person worked, so today's record answers.
  const { rows: people } = await tx.execute(
    sql`SELECT id,department,branch_id FROM campus.employees`,
  )
  const slips = (
    draft?.slips.filter((slip) => slip.gross) ??
    (
      await tx.execute(
        sql`SELECT slip FROM campus.payslips WHERE run_id=${run.id as string} ORDER BY slip->>'name',employee_id`,
      )
    ).rows.map((row) => row.slip as Payslip)
  ).map((slip) => {
    const now = people.find((p) => p.id === slip.employeeId)
    return {
      ...slip,
      department: slip.department ?? String(now?.department ?? 'Not known'),
      branchId: (slip.branchId === undefined ? now?.branch_id : slip.branchId) as string | null,
    }
  })
  return {
    slips: slips.filter((slip) => !branch || slip.branchId === branch),
    final: !!run,
    unmarked: draft?.unmarked ?? 0,
    missing: draft?.missing.length ?? 0,
  }
}
type Month = Awaited<ReturnType<typeof monthSlips>>

const draftNotes = (month: string, m: Month) =>
  m.final
    ? []
    : [
        `Payroll for ${monthName(month)} is not final, so these figures can still change.`,
        ...(m.unmarked
          ? [`${m.unmarked} attendance days are not marked. They count as days at work.`]
          : []),
        ...(m.missing
          ? [`${m.missing} ${m.missing === 1 ? 'person has' : 'people have'} no salary yet.`]
          : []),
      ]
const figures = ({ slips, final }: Month) => [
  { label: 'People paid', value: String(slips.length), note: final ? 'Final' : 'Not final yet' },
  { label: 'Gross pay', value: rupees(total(slips, 'gross')) },
  { label: 'Deductions', value: rupees(total(slips, 'deductions')) },
  { label: 'Net pay', value: rupees(total(slips, 'net')) },
]
const empty = 'No salaries for this month.'

export async function salaries(tx: Tx, { month, branch }: Scope): Promise<Body> {
  const now = await monthSlips(tx, month, branch)
  const { slips } = now
  // One column for each salary line, however its capitals are written.
  const names = (kind: SalaryLine['kind']) => [
    ...new Map(
      slips
        .flatMap((slip) => slip.lines)
        .filter((line) => line.kind === kind)
        .map((line) => [line.name.toLowerCase(), line.name]),
    ),
  ]
  const amount = (slip: Payslip, kind: SalaryLine['kind'], key: string) =>
    slip.lines.find((line) => line.kind === kind && line.name.toLowerCase() === key)?.amount ?? 0
  const earnings = names('Earning')
  const deductions = names('Deduction')
  const cells = (slip: Payslip) => [
    ...earnings.map(([key]) => amount(slip, 'Earning', key)),
    slip.gross,
    ...deductions.map(([key]) => amount(slip, 'Deduction', key)),
    slip.deductions,
    slip.net,
  ]
  const money = (label: string): ReportColumn => ({ label, kind: 'money' })
  const rows = slips.map(cells)
  return {
    figures: figures(now),
    tables: [
      {
        title: monthName(month),
        columns: [
          { label: 'Name' },
          { label: 'Role' },
          { label: 'Department' },
          { label: 'Days paid', kind: 'number' },
          ...earnings.map(([, name]) => money(name)),
          money('Gross pay'),
          ...deductions.map(([, name]) => money(name)),
          money('Deductions'),
          money('Net pay'),
        ],
        rows: slips.map((slip, i) => ({
          person: slip.employeeId,
          note: slip.code,
          cells: [slip.name, slip.designation, slip.department, slip.payDays, ...rows[i]],
        })),
        total: slips.length
          ? [
              'Total',
              null,
              null,
              null,
              ...rows[0].map((_, i) => rows.reduce((n, r) => n + r[i], 0)),
            ]
          : undefined,
        empty,
      },
    ],
    notes: draftNotes(month, now),
  }
}

export async function cost(tx: Tx, { month, branch }: Scope): Promise<Body> {
  const now = await monthSlips(tx, month, branch)
  const { slips } = now
  const gross = total(slips, 'gross')
  const line = (rows: Payslip[]): ReportCell[] => [
    rows.length,
    total(rows, 'gross'),
    total(rows, 'deductions'),
    total(rows, 'net'),
    gross ? Math.round((total(rows, 'gross') / gross) * 1000) / 10 + '%' : '–',
  ]
  const table = (title: string, first: string, groups: Map<string, Payslip[]>) => ({
    title,
    columns: [
      { label: first },
      { label: 'People', kind: 'number' as const },
      { label: 'Gross pay', kind: 'money' as const },
      { label: 'Deductions', kind: 'money' as const },
      { label: 'Net pay', kind: 'money' as const },
      { label: 'Share of gross pay', kind: 'number' as const },
    ],
    rows: [...groups]
      .sort(([, a], [, b]) => total(b, 'gross') - total(a, 'gross'))
      .map(([name, rows]) => ({ cells: [name, ...line(rows)] })),
    total: slips.length ? ['Total', ...line(slips)] : undefined,
    empty,
  })
  const branches = await listBranches(tx)
  const place = (id: string | null) => branches.find((b) => b.id === id)?.name ?? 'Whole school'
  return {
    figures: figures(now),
    tables: [
      table(
        'By department',
        'Department',
        groupBy(slips, (slip) => slip.department),
      ),
      ...(branches.length > 1 && !branch
        ? [
            table(
              'By branch',
              'Branch',
              groupBy(slips, (slip) => place(slip.branchId)),
            ),
          ]
        : []),
    ],
    notes: [
      ...draftNotes(month, now),
      'This is the pay on the payslips. Contributions that the school pays on top are not recorded yet.',
    ],
  }
}

const previousMonth = (month: string) => {
  const [year, number] = month.split('-').map(Number)
  return number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, '0')}`
}

export async function comparison(tx: Tx, { month, branch }: Scope): Promise<Body> {
  const earlier = previousMonth(month)
  const now = await monthSlips(tx, month, branch)
  const before = await monthSlips(tx, earlier, branch)
  const { rows: dates } = await tx.execute(sql`SELECT e.id,e.joined>=${firstDay(earlier)} AS new,
      coalesce(e.left_on<(${firstDay(month)}::date+interval '1 month'),false) AS gone,
      EXISTS(SELECT FROM campus.salaries s WHERE (s.school_id,s.employee_id)=(e.school_id,e.id) AND s.starts=${firstDay(month)}) AS raised
    FROM campus.employees e`)
  const why = (a: Payslip | undefined, b: Payslip | undefined, id: string) => {
    const person = dates.find((d) => d.id === id)
    const reasons: string[] = []
    if (person?.new && (!a || a.payDays < a.monthDays)) reasons.push('Joined')
    if (person?.gone) reasons.push('Left')
    if (person?.raised && a && b) reasons.push('Salary changed')
    if (a && b && a.unpaidDays !== b.unpaidDays)
      reasons.push(`Unpaid days ${a.unpaidDays} to ${b.unpaidDays}`)
    return (
      reasons.join(', ') ||
      (a && b ? 'Salary lines or days differ' : a ? 'Not paid now' : 'Not paid before')
    )
  }
  const people = [
    ...new Map([...before.slips, ...now.slips].map((s) => [s.employeeId, s.name])),
  ].sort(([, a], [, b]) => a.localeCompare(b))
  const rows = people.flatMap(([id, name]) => {
    const a = before.slips.find((s) => s.employeeId === id)
    const b = now.slips.find((s) => s.employeeId === id)
    if (a?.net === b?.net && a?.gross === b?.gross) return []
    const change = (b?.net ?? 0) - (a?.net ?? 0)
    return [
      {
        person: id,
        note: (b ?? a)?.code,
        cells: [name, a?.net ?? 0, b?.net ?? 0, change, why(a, b, id)] as ReportCell[],
      },
    ]
  })
  const change = total(now.slips, 'net') - total(before.slips, 'net')
  return {
    figures: [
      {
        label: monthName(earlier),
        value: rupees(total(before.slips, 'net')),
        note: `Net pay of ${before.slips.length} people`,
      },
      {
        label: monthName(month),
        value: rupees(total(now.slips, 'net')),
        note: `Net pay of ${now.slips.length} people`,
      },
      { label: 'Change', value: (change > 0 ? '+' : '') + rupees(change) },
      { label: 'People with a change', value: String(rows.length) },
    ],
    tables: [
      {
        title: 'What changed',
        columns: [
          { label: 'Name' },
          { label: monthName(earlier), kind: 'money' },
          { label: monthName(month), kind: 'money' },
          { label: 'Change', kind: 'money' },
          { label: 'Why' },
        ],
        rows,
        empty: 'Everyone is paid the same in both months.',
      },
    ],
    notes: [...draftNotes(earlier, before), ...draftNotes(month, now)],
  }
}
