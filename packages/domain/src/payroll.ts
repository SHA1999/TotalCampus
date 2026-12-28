import {
  id as validId,
  monthQuery,
  payrollPayment,
  payrollPosting,
  payRunCommand,
  reversalCommand,
  salaryCommand,
  type Payroll,
  type PayRunList,
  type PayRunState,
  type Payslip,
  type SalaryLine,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import { needsWholeSchool, wholeSchool } from './branches'
import { conflict } from './conflict'
import {
  bank,
  checkPostingDate,
  digest,
  lockLedger,
  post,
  replayed,
  reverse,
  salariesPayable,
  schoolToday,
  type Line,
} from './ledger'
import { lockStaff } from './staff'

const salaries = '5000'
const withheld = '2100'
export const firstDay = (month: string) => month + '-01'
export const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate()
export const monthName = (month: string) =>
  new Date(firstDay(month)).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
const stateOf = (run: Record<string, unknown>): PayRunState =>
  run.payment_entry ? 'Paid' : run.entry_id ? 'Posted' : 'Ready to post'

export async function liveRun(tx: Tx, month: string) {
  return (
    await tx.execute(
      sql`SELECT id,entry_id,payment_entry FROM campus.pay_runs WHERE month=${firstDay(month)} AND status='Final'`,
    )
  ).rows[0]
}

// Everyone employed in the month, with pay worked out from salary, attendance and approved leave.
export async function workOut(tx: Tx, month: string) {
  const monthDays = daysIn(month)
  const first = firstDay(month)
  const last = `${month}-${monthDays}`
  const today = await schoolToday(tx)
  const { rows } = await tx.execute(sql`SELECT e.id,e.name,e.code,e.designation,s.lines,
      e.department,e.branch_id,
      (least(e.left_on,${last}::date)-greatest(e.joined,${first}::date)+1)::int AS employed,d.unpaid,d.unmarked
    FROM campus.employees e
    LEFT JOIN LATERAL (SELECT lines FROM campus.salaries x WHERE (x.school_id,x.employee_id)=(e.school_id,e.id)
      AND x.starts<=${first} ORDER BY x.starts DESC LIMIT 1) s ON true
    CROSS JOIN LATERAL (
      SELECT coalesce(sum(greatest(0,CASE m.status WHEN 'Present' THEN 0 WHEN 'Late' THEN 0 WHEN 'Half day' THEN 0.5 WHEN 'Absent' THEN 1 WHEN 'Leave' THEN 1
            ELSE coalesce(l.part,0) END - CASE WHEN l.paid THEN l.part ELSE 0 END)),0)::float8 AS unpaid,
          count(*) FILTER(WHERE m.day IS NULL AND l.part IS NULL AND w.day<=${today})::int AS unmarked
      FROM campus.work_days(greatest(e.joined,${first}::date),least(e.left_on,${last}::date)) w
      LEFT JOIN campus.staff_marks m ON (m.school_id,m.employee_id,m.day)=(e.school_id,e.id,w.day)
      LEFT JOIN LATERAL (SELECT CASE WHEN v.half THEN 0.5 ELSE 1 END AS part,t.paid FROM campus.staff_leave v
        JOIN campus.leave_types t ON (t.school_id,t.id)=(v.school_id,v.type_id)
        WHERE (v.school_id,v.employee_id)=(e.school_id,e.id) AND v.status='Approved' AND w.day BETWEEN v.from_day AND v.to_day) l ON true
    ) d
    WHERE e.joined<=${last} AND (e.left_on IS NULL OR e.left_on>=${first}) ORDER BY e.name,e.id`)
  const slips = rows
    .filter((row) => row.lines)
    .map((row): Payslip => {
      const unpaidDays = Number(row.unpaid)
      const payDays = Number(row.employed) - unpaidDays
      const all = row.lines as SalaryLine[]
      const earnings = all
        .filter((line) => line.kind === 'Earning')
        .map((line) => ({ ...line, amount: Math.round((line.amount * payDays) / monthDays) }))
        .filter((line) => line.amount)
      // Deductions are fixed amounts, and are skipped when nothing was earned.
      const taken = earnings.length ? all.filter((line) => line.kind === 'Deduction') : []
      const sum = (lines: SalaryLine[]) => lines.reduce((total, line) => total + line.amount, 0)
      const gross = sum(earnings)
      const deductions = sum(taken)
      return {
        employeeId: String(row.id),
        name: String(row.name),
        code: String(row.code),
        designation: String(row.designation),
        department: String(row.department),
        branchId: row.branch_id as string | null,
        month,
        monthDays,
        payDays,
        unpaidDays,
        lines: [...earnings, ...taken],
        gross,
        deductions,
        net: gross - deductions,
      }
    })
  return {
    slips,
    missing: rows
      .filter((row) => !row.lines)
      .map((row) => ({ employeeId: String(row.id), name: String(row.name) })),
    unmarked: rows.reduce((total, row) => total + Number(row.unmarked), 0),
  }
}

// A payroll covers everyone, so somebody who sees only some branches would leave people out.
const everyBranch = (tx: Tx) =>
  needsWholeSchool(tx, 'A payroll covers every branch. Ask an HR manager who works at all of them.')

export async function payroll(tx: Tx, input: unknown): Promise<Payroll> {
  await requireAccess(tx, 'hrManage')
  const currentMonth = (await schoolToday(tx)).slice(0, 7)
  const { month = currentMonth } = monthQuery.parse(input)
  const run = await liveRun(tx, month)
  const { rows: people } = await tx.execute(sql`SELECT e.id AS "employeeId",e.name,e.code,
      coalesce((SELECT jsonb_agg(jsonb_build_object('starts',to_char(s.starts,'YYYY-MM'),'lines',s.lines,'version',s.version) ORDER BY s.starts DESC)
        FROM campus.salaries s WHERE (s.school_id,s.employee_id)=(e.school_id,e.id)),'[]') AS history
    FROM campus.employees e WHERE e.left_on IS NULL OR e.left_on>=${firstDay(month)} ORDER BY e.name,e.id`)
  const figures = run
    ? {
        slips: (
          await tx.execute(
            sql`SELECT slip FROM campus.payslips WHERE run_id=${run.id as string} ORDER BY slip->>'name',employee_id`,
          )
        ).rows.map((row) => row.slip as Payslip),
        missing: [],
        unmarked: 0,
      }
    : await workOut(tx, month)
  return {
    month,
    currentMonth,
    wholeSchool: await wholeSchool(tx),
    run: run ? { id: String(run.id), state: stateOf(run) } : null,
    ...figures,
    salaries: people as unknown as Payroll['salaries'],
  }
}

export async function saveSalary(tx: Tx, input: unknown) {
  await requireAccess(tx, 'hrManage')
  const c = salaryCommand.parse(input)
  const total = (kind: SalaryLine['kind']) =>
    c.lines.reduce((sum, line) => sum + (line.kind === kind ? line.amount : 0), 0)
  if (!total('Earning')) throw invalid('Add at least one earning.')
  if (total('Deduction') > total('Earning'))
    throw invalid('Deductions cannot be more than earnings.')
  if (new Set(c.lines.map((line) => line.name.toLowerCase())).size !== c.lines.length)
    throw invalid('Use each salary line name once.')
  await lockStaff(tx)
  const person = await tx.execute(sql`SELECT 1 FROM campus.employees WHERE id=${c.employeeId}`)
  if (!person.rowCount) throw missing()
  const starts = firstDay(c.starts)
  const [old] = (
    await tx.execute(
      sql`SELECT lines,version FROM campus.salaries WHERE employee_id=${c.employeeId} AND starts=${starts}`,
    )
  ).rows
  const shape = (lines: SalaryLine[]) =>
    JSON.stringify(lines.map((line) => [line.name, line.kind, line.amount]))
  if (
    old &&
    shape(old.lines as SalaryLine[]) === shape(c.lines) &&
    [c.version, c.version + 1].includes(Number(old.version))
  )
    return { ok: true }
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  const [paid] = (
    await tx.execute(sql`SELECT to_char(max(month),'YYYY-MM') AS month FROM campus.pay_runs
      WHERE status='Final' AND month>=${starts}`)
  ).rows
  if (paid.month)
    throw new Problem(
      409,
      `Payroll for ${monthName(String(paid.month))} is final. Choose a later month.`,
    )
  const lines = JSON.stringify(c.lines)
  await tx.execute(sql`INSERT INTO campus.salaries(school_id,employee_id,starts,lines,actor)
    VALUES(campus.school_ctx(),${c.employeeId},${starts},${lines}::jsonb,campus.user_ctx())
    ON CONFLICT(school_id,employee_id,starts) DO UPDATE SET lines=excluded.lines,actor=excluded.actor,version=campus.salaries.version+1`)
  return { ok: true }
}

// Fix the month's payslips. The ledger changes only when accounts posts the run.
export async function finalisePayroll(tx: Tx, input: unknown) {
  await requireAccess(tx, 'hrManage')
  const c = payRunCommand.parse(input)
  await everyBranch(tx)
  await lockStaff(tx)
  const [old] = (
    await tx.execute(
      sql`SELECT to_char(month,'YYYY-MM') AS month,employees,net::float8 FROM campus.pay_runs WHERE id=${c.id}`,
    )
  ).rows
  if (old) {
    if (old.month !== c.month || old.employees !== c.employees || old.net !== c.net)
      throw new Problem(409, 'This request ID is already in use.')
    return { id: c.id }
  }
  if (c.month > (await schoolToday(tx)).slice(0, 7))
    throw invalid('Choose this month or an earlier one.')
  if (await liveRun(tx, c.month))
    throw new Problem(409, `Payroll for ${monthName(c.month)} is already final.`)
  const slips = (await workOut(tx, c.month)).slips.filter((slip) => slip.gross)
  if (!slips.length) throw new Problem(409, 'Nobody has a salary to pay for this month.')
  const short = slips.find((slip) => slip.net < 0)
  if (short)
    throw new Problem(
      409,
      `Deductions for ${short.name} are more than this month’s pay. Change their salary first.`,
    )
  const sum = (key: 'gross' | 'deductions' | 'net') =>
    slips.reduce((total, slip) => total + slip[key], 0)
  if (slips.length !== c.employees || sum('net') !== c.net)
    throw new Problem(409, 'The payroll figures have changed. Refresh and check them again.')
  await tx.execute(sql`INSERT INTO campus.pay_runs(school_id,id,month,employees,gross,deductions,actor)
    VALUES(campus.school_ctx(),${c.id},${firstDay(c.month)},${slips.length},${sum('gross')},${sum('deductions')},campus.user_ctx())`)
  await tx.execute(sql`INSERT INTO campus.payslips(school_id,run_id,employee_id,slip)
    SELECT campus.school_ctx(),${c.id}::uuid,(x->>'employeeId')::uuid,x FROM jsonb_array_elements(${JSON.stringify(slips)}::jsonb) x`)
  return { id: c.id }
}

async function readRun(tx: Tx, key: string) {
  const id = validId.parse(key).toLowerCase()
  const [run] = (
    await tx.execute(sql`SELECT id,to_char(month,'YYYY-MM') AS month,status,gross::float8,deductions::float8,net::float8,
      entry_id,payment_entry FROM campus.pay_runs WHERE id=${id}`)
  ).rows
  if (!run) throw missing()
  return { ...run, id, month: String(run.month) } as typeof run & { id: string; month: string }
}

export async function cancelPayroll(tx: Tx, key: string) {
  await requireAccess(tx, 'hrManage')
  await everyBranch(tx)
  await lockStaff(tx)
  const run = await readRun(tx, key)
  if (run.status === 'Cancelled') return { ok: true }
  if (run.entry_id)
    throw new Problem(409, 'This payroll is in the accounts. Ask accounts to reverse it first.')
  await tx.execute(sql`UPDATE campus.pay_runs SET status='Cancelled' WHERE id=${run.id}`)
  return { ok: true }
}

// Accounts works with monthly totals and never reads individual payslips. Somebody limited to branches
// gets the totals of those.
export async function payRuns(tx: Tx): Promise<PayRunList> {
  await requireAccess(tx, 'fees')
  const { rows } = await tx.execute(sql`SELECT r.id,to_char(r.month,'YYYY-MM') AS month,
      b.employees,b.gross::float8,b.deductions::float8,b.net::float8,b.branches,r.entry_id,r.payment_entry,
      (SELECT voucher FROM campus.journal_entries e WHERE (e.school_id,e.id)=(r.school_id,r.entry_id)) AS voucher,
      (SELECT voucher FROM campus.journal_entries e WHERE (e.school_id,e.id)=(r.school_id,r.payment_entry)) AS "paymentVoucher"
    FROM campus.pay_runs r CROSS JOIN LATERAL (SELECT sum(p.employees)::int AS employees,sum(p.gross) AS gross,
        sum(p.deductions) AS deductions,sum(p.net) AS net,
        jsonb_agg(jsonb_build_object('branch',p.branch_id,'gross',p.gross)) AS branches
      FROM campus.pay_run_branches(r.id) p) b
    WHERE r.status='Final' AND b.employees>0 ORDER BY r.month DESC LIMIT 60`)
  return {
    today: await schoolToday(tx),
    runs: rows.map(({ entry_id, payment_entry, ...row }) => ({
      ...row,
      state: stateOf({ entry_id, payment_entry }),
    })) as unknown as PayRunList['runs'],
  }
}

async function openRun(tx: Tx, key: string, request: { id: string; hash: string }) {
  await requireAccess(tx, 'payment')
  await needsWholeSchool(
    tx,
    'A payroll covers every branch. Ask an accountant who works at all of them.',
  )
  await lockStaff(tx)
  await lockLedger(tx)
  const previous = await replayed(tx, request)
  if (previous) return { previous }
  const run = await readRun(tx, key)
  if (run.status !== 'Final') throw new Problem(409, 'HR cancelled this payroll.')
  return { run }
}

async function runBranches(tx: Tx, run: string) {
  const { rows } = await tx.execute(
    sql`SELECT branch_id AS branch,gross::float8,deductions::float8,net::float8 FROM campus.pay_run_branches(${run})`,
  )
  return rows as { branch: string | null; gross: number; deductions: number; net: number }[]
}

export async function postPayroll(tx: Tx, key: string, input: unknown) {
  const c = payrollPosting.parse(input)
  const request = { id: c.requestId, hash: digest('post payroll', key, c) }
  const { run, previous } = await openRun(tx, key, request)
  if (!run) return { id: previous }
  if (run.entry_id) throw new Problem(409, 'This payroll is already posted.')
  await checkPostingDate(tx, c.posted)
  // Each branch carries the pay of its own staff. People who work for the whole school are shared.
  const parts = await runBranches(tx, run.id)
  const lines: Line[] = [
    ...parts.map((x) => ({ account: salaries, debit: x.gross, branch: x.branch })),
    ...parts.map((x) => ({ account: withheld, credit: x.deductions, branch: x.branch })),
    ...parts.map((x) => ({ account: salariesPayable, credit: x.net, branch: x.branch })),
  ]
  const entry = await post(tx, {
    kind: 'Payroll',
    posted: c.posted,
    memo: 'Payroll for ' + monthName(run.month),
    branch: null,
    lines: lines.filter((line) => line.debit || line.credit),
    request,
  })
  await tx.execute(sql`UPDATE campus.pay_runs SET entry_id=${entry} WHERE id=${run.id}`)
  return { id: entry }
}

export async function payPayroll(tx: Tx, key: string, input: unknown) {
  const c = payrollPayment.parse(input)
  const request = { id: c.requestId, hash: digest('pay payroll', key, c) }
  const { run, previous } = await openRun(tx, key, request)
  if (!run) return { id: previous }
  if (!run.entry_id) throw new Problem(409, 'Post this payroll before recording its payment.')
  if (run.payment_entry) throw new Problem(409, 'This payroll is already paid.')
  if (!run.net) throw new Problem(409, 'There is nothing to pay after deductions.')
  await checkPostingDate(tx, c.posted)
  const { rows } =
    await tx.execute(sql`SELECT branch_id AS branch,credit::float8 AS net FROM campus.journal_lines
    WHERE entry_id=${run.entry_id} AND account=${salariesPayable} ORDER BY line`)
  const posted = rows as { branch: string | null; net: number }[]
  const entry = await post(tx, {
    kind: 'Salary payment',
    posted: c.posted,
    memo: `Salaries paid for ${monthName(run.month)} by ${c.method}`,
    branch: null,
    // The same split as when the payroll was posted, also when that was before accounts had branches.
    lines: posted.flatMap(({ branch, net }) => [
      { account: salariesPayable, debit: net, branch },
      { account: bank[c.method], credit: net, branch },
    ]),
    request,
  })
  await tx.execute(sql`UPDATE campus.pay_runs SET payment_entry=${entry} WHERE id=${run.id}`)
  return { id: entry }
}

// Reverses the payment first, then the payroll entry itself.
export async function undoPayroll(tx: Tx, key: string, input: unknown) {
  const c = reversalCommand.parse(input)
  const request = { id: c.requestId, hash: digest('undo payroll', key, c) }
  const { run, previous } = await openRun(tx, key, request)
  if (!run) return { id: previous }
  const entry = run.payment_entry ?? run.entry_id
  if (!entry) throw new Problem(409, 'This payroll is not in the accounts.')
  const id = await reverse(tx, String(entry), c.reason, request)
  await tx.execute(
    run.payment_entry
      ? sql`UPDATE campus.pay_runs SET payment_entry=NULL WHERE id=${run.id}`
      : sql`UPDATE campus.pay_runs SET entry_id=NULL WHERE id=${run.id}`,
  )
  return { id }
}
