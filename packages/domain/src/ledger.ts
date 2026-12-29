import { createHash, randomUUID } from 'node:crypto'
import { sql, type Tx } from '@campus/database'
import { invalid, Problem } from './base'

// Fees receivable mirrors the fee bills, so only bills and payments may post to it.
export const receivable = '1200'
export const gstPayable = '2400'
// Salaries payable mirrors the pay runs.
export const salariesPayable = '2200'
// These mirror purchasing, stock and the asset register.
export const stockInHand = '1300'
export const equipment = '1500'
export const wornOut = '1590'
export const payable = '2000'
export const depreciation = '5040'
export const assetResult = '5050'
export const stockAdjustments = '5060'
export const costOfGoods = '5070'
export const generalFund = '3000'
export const concessions = '5900'
export const bank = { Cash: '1000', UPI: '1010', 'Bank transfer': '1010', Cheque: '1010' } as const

const series = {
  Journal: 'JV',
  'Fee bill': 'FB',
  'Fee payment': 'RC',
  Concession: 'CN',
  Reversal: 'RV',
  'Year close': 'CL',
  Payroll: 'PR',
  'Salary payment': 'PY',
  'Supplier bill': 'SB',
  'Supplier payment': 'SP',
  Stock: 'ST',
  Asset: 'FA',
  Depreciation: 'DP',
  Refund: 'RF',
} as const
export type Line = {
  account: string
  debit?: number
  credit?: number
  student?: string
  // Set when the lines of one entry belong to different branches.
  branch?: string | null
}
type Request = { id: string; hash: string }
type Posting = {
  kind: keyof typeof series
  posted: string
  memo: string
  // Null is shared by the whole school. A line can name its own.
  branch: string | null
  lines: Line[]
  reverses?: string
  request?: Request
}

export const digest = (...parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')
export const fiscalYear = (date: string) =>
  Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0)
export const fiscalLabel = (year: number) => year + '–' + String((year + 1) % 100).padStart(2, '0')

// Serialise postings in a school so balances, numbering and closing stay consistent.
export async function lockLedger(tx: Tx) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(9,hashtext(campus.school_ctx()))`)
}

export async function schoolToday(tx: Tx) {
  const { rows } = await tx.execute(
    sql`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today`,
  )
  return String(rows[0].today)
}

// Returns the earlier entry when the same command is sent again.
// An ID for one of several entries that a single request makes, the same again on a retry.
export const idFrom = (hash: string) =>
  [
    hash.slice(0, 8),
    hash.slice(8, 12),
    '4' + hash.slice(13, 16),
    '8' + hash.slice(17, 20),
    hash.slice(20, 32),
  ].join('-')

export async function replayed(tx: Tx, request: Request) {
  const [entry] = (
    await tx.execute(
      sql`SELECT id,payload_hash FROM campus.journal_entries WHERE request_id=${request.id}`,
    )
  ).rows
  if (entry && entry.payload_hash !== request.hash)
    throw new Problem(409, 'This request ID is already in use.')
  return entry ? String(entry.id) : undefined
}

export async function checkPostingDate(tx: Tx, posted: string) {
  const today = await schoolToday(tx)
  if (posted > today) throw invalid('Choose a posting date on or before today.')
  const year = fiscalYear(posted)
  if (year < fiscalYear(today) - 1)
    throw invalid('Choose a date in the current or previous financial year.')
  const closed = await tx.execute(
    sql`SELECT 1 FROM campus.fiscal_years WHERE year=${year} AND closing_entry IS NOT NULL`,
  )
  if (closed.rowCount)
    throw new Problem(409, `Financial year ${fiscalLabel(year)} is closed. Choose a later date.`)
}

// Accounts a school can buy or issue to, leaving out those that CampusWeave posts to.
export async function spendAccounts(tx: Tx) {
  const { rows } = await tx.execute(
    sql`SELECT code,name FROM campus.accounts WHERE active AND NOT system AND type='Expense' ORDER BY code`,
  )
  return rows as { code: string; name: string }[]
}

export async function reserveNumbers(
  tx: Tx,
  kind: Posting['kind'] | 'Purchase order',
  posted: string,
  count = 1,
) {
  const letters = kind === 'Purchase order' ? 'PO' : series[kind]
  const year = fiscalYear(posted)
  await tx.execute(
    sql`INSERT INTO campus.fiscal_years(school_id,year) VALUES(campus.school_ctx(),${year}) ON CONFLICT DO NOTHING`,
  )
  const [row] = (
    await tx.execute(sql`INSERT INTO campus.voucher_counters AS c(school_id,series,year,last)
      VALUES(campus.school_ctx(),${letters},${year},${count})
      ON CONFLICT(school_id,series,year) DO UPDATE SET last=c.last+excluded.last RETURNING last`)
  ).rows
  return { series: letters, year, first: Number(row.last) - count + 1 }
}

// The caller holds the ledger lock and has checked the posting date.
export async function post(tx: Tx, p: Posting) {
  const id = randomUUID()
  const n = await reserveNumbers(tx, p.kind, p.posted)
  await tx.execute(sql`INSERT INTO campus.journal_entries(school_id,id,series,number,year,posted,kind,memo,actor,reverses,request_id,payload_hash)
    VALUES(campus.school_ctx(),${id},${n.series},${n.first},${n.year},${p.posted},${p.kind},${p.memo},campus.user_ctx(),
      ${p.reverses ?? null},${p.request?.id ?? null},${p.request?.hash ?? null})`)
  const lines = p.lines.map((line, i) => ({
    line: i + 1,
    account: line.account,
    student: line.student ?? null,
    debit: line.debit ?? 0,
    credit: line.credit ?? 0,
    branch: line.branch === undefined ? p.branch : line.branch,
  }))
  await tx.execute(sql`INSERT INTO campus.journal_lines(school_id,entry_id,line,account,student_id,debit,credit,branch_id)
    SELECT campus.school_ctx(),${id}::uuid,x.line,x.account,x.student,x.debit,x.credit,
      coalesce(x.branch,(SELECT campus.single_branch()))
    FROM jsonb_to_recordset(${JSON.stringify(lines)}::jsonb) x(line smallint,account text,student uuid,debit bigint,credit bigint,branch uuid)`)
  return id
}

// Splits amounts by their branch, for the side of an entry that has one line for each branch.
export function byBranch(rows: { branch: string | null; amount: number }[]) {
  const sums = new Map<string | null, number>()
  for (const { branch, amount } of rows) sums.set(branch, (sums.get(branch) ?? 0) + amount)
  return [...sums].map(([branch, amount]) => ({ branch, amount })).filter((x) => x.amount)
}

// Post the opposite of an existing entry on today's date.
export async function reverse(tx: Tx, entry: string, reason: string, request: Request) {
  const [{ whole }] = (await tx.execute(sql`SELECT campus.sees_entry(${entry}) AS whole`)).rows
  if (!whole)
    throw new Problem(
      409,
      'This entry also covers another branch or the whole school. Ask someone who works at every branch.',
    )
  const { rows } =
    await tx.execute(sql`SELECT e.voucher,l.account,l.student_id,l.branch_id,l.debit::float8,l.credit::float8
      FROM campus.journal_entries e JOIN campus.journal_lines l ON (l.school_id,l.entry_id)=(e.school_id,e.id)
      WHERE e.id=${entry} ORDER BY l.line`)
  return post(tx, {
    kind: 'Reversal',
    posted: await schoolToday(tx),
    memo: `Reversal of ${rows[0].voucher}: ${reason}`,
    reverses: entry,
    request,
    branch: null,
    lines: rows.map((row) => ({
      account: String(row.account),
      student: row.student_id ? String(row.student_id) : undefined,
      debit: Number(row.credit),
      credit: Number(row.debit),
      branch: row.branch_id as string | null,
    })),
  })
}
