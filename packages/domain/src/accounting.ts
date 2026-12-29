import {
  accountCommand,
  closeYearCommand,
  controlledAccounts,
  id as validId,
  journalCommand,
  journalQuery,
  ledgerQuery,
  reversalCommand,
  sharedBranch,
  type Journal,
  type Ledger,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import { costBranch, listBranches, needsWholeSchool } from './branches'
import { conflict } from './conflict'
import {
  byBranch,
  checkPostingDate,
  digest,
  fiscalLabel,
  fiscalYear,
  generalFund,
  lockLedger,
  post,
  replayed,
  reverse,
  schoolToday,
  type Line,
} from './ledger'

// The chosen days, or the whole financial year.
function periodOf(year: number, from = `${year}-04-01`, to = `${year + 1}-03-31`) {
  if (fiscalYear(from) !== year || fiscalYear(to) !== year)
    throw invalid(`Choose dates inside the financial year ${fiscalLabel(year)}.`)
  if (from > to) throw invalid('The first date must be on or before the last date.')
  return { from, to }
}

// Matches the lines (l) of one branch, or those that belong to none.
const ofBranch = (branch?: string) =>
  !branch
    ? sql`true`
    : branch === sharedBranch
      ? sql`l.branch_id IS NULL`
      : sql`l.branch_id=${branch}::uuid`

export async function ledger(tx: Tx, input: unknown): Promise<Ledger> {
  await requireAccess(tx, 'fees')
  const today = await schoolToday(tx)
  const currentYear = fiscalYear(today)
  const q = ledgerQuery.parse(input)
  const year = q.year ?? currentYear
  const { from, to } = periodOf(year, q.from, q.to)
  const inside = sql`e.posted BETWEEN ${from}::date AND ${to}::date`
  const { rows: years } = await tx.execute(sql`SELECT y.year,y.closing_entry IS NOT NULL AS closed,
      (SELECT count(*)::int FROM campus.journal_entries e WHERE (e.school_id,e.year)=(y.school_id,y.year)) AS entries
      FROM campus.fiscal_years y ORDER BY y.year DESC`)
  const { rows: accounts } =
    await tx.execute(sql`SELECT a.code,a.name,a.type,a.system,a.active,a.version,
      coalesce(sum(l.debit-l.credit) FILTER(WHERE e.posted<${from}::date),0)::float8 AS opening,
      coalesce(sum(l.debit) FILTER(WHERE ${inside}),0)::float8 AS debit,
      coalesce(sum(l.credit) FILTER(WHERE ${inside}),0)::float8 AS credit,
      coalesce(sum(l.debit-l.credit) FILTER(WHERE ${inside} AND e.kind<>'Year close'),0)::float8 AS result
      FROM campus.accounts a LEFT JOIN campus.journal_lines l ON (l.school_id,l.account)=(a.school_id,a.code)
      LEFT JOIN campus.journal_entries e ON (e.school_id,e.id)=(l.school_id,l.entry_id)
      GROUP BY a.school_id,a.code ORDER BY a.code`)
  const { rows: results } =
    (await listBranches(tx)).length > 1
      ? await tx.execute(sql`SELECT l.account,l.branch_id AS branch,sum(l.credit-l.debit)::float8 AS amount
          FROM campus.journal_entries e JOIN campus.journal_lines l ON (l.school_id,l.entry_id)=(e.school_id,e.id)
          JOIN campus.accounts a ON (a.school_id,a.code)=(l.school_id,l.account)
          WHERE a.type IN ('Income','Expense') AND e.kind<>'Year close' AND ${inside} GROUP BY 1,2`)
      : { rows: [] }
  return { year, from, to, currentYear, today, years, accounts, results } as unknown as Ledger
}

export async function journal(tx: Tx, input: unknown): Promise<Journal> {
  await requireAccess(tx, 'fees')
  const { year, account = null, branch, q, page, ...days } = journalQuery.parse(input)
  const { from, to } = periodOf(year, days.from, days.to)
  const pageSize = 20
  const matches = sql`FROM campus.journal_entries e WHERE e.year=${year} AND ((${!account && !branch} AND (SELECT campus.my_branches()) IS NULL) OR EXISTS(
    SELECT FROM campus.journal_lines l WHERE (l.school_id,l.entry_id)=(e.school_id,e.id)
      AND (${account}::text IS NULL OR l.account=${account}) AND ${ofBranch(branch)}))
    AND e.posted BETWEEN ${from}::date AND ${to}::date
    AND (${q}='' OR strpos(lower(e.voucher||' '||e.memo),lower(${q}))>0)`
  const [{ total }] = (await tx.execute(sql`SELECT count(*)::int AS total ${matches}`)).rows
  const { rows: entries } = await tx.execute(sql`SELECT e.id,e.voucher,e.posted::text,e.kind,e.memo,
      coalesce((SELECT d.name FROM campus.directory() d WHERE d.login=e.actor),e.actor) AS actor,
      EXISTS(SELECT FROM campus.journal_entries r WHERE (r.school_id,r.reverses)=(e.school_id,e.id)) AS reversed,
      (SELECT r.voucher FROM campus.journal_entries r WHERE (r.school_id,r.id)=(e.school_id,e.reverses)) AS reverses,
      (SELECT jsonb_agg(jsonb_build_object('account',l.account,'name',a.name,'student',s.name,'branch',l.branch_id,'debit',l.debit,'credit',l.credit) ORDER BY l.line)
        FROM campus.journal_lines l JOIN campus.accounts a ON (a.school_id,a.code)=(l.school_id,l.account)
        LEFT JOIN campus.students s ON (s.school_id,s.id)=(l.school_id,l.student_id)
        WHERE (l.school_id,l.entry_id)=(e.school_id,e.id)) AS lines
      ${matches} ORDER BY e.posted DESC,e.created DESC,e.series,e.number DESC
      LIMIT ${pageSize} OFFSET ${page * pageSize}`)
  return { entries, total, pageSize } as unknown as Journal
}

export async function changeAccount(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = accountCommand.parse(input)
  if (c.action === 'create') {
    const added = await tx.execute(sql`INSERT INTO campus.accounts(school_id,code,name,type)
      VALUES(campus.school_ctx(),${c.code},${c.name},${c.type}) ON CONFLICT DO NOTHING RETURNING code`)
    if (!added.rowCount) {
      const same = await tx.execute(
        sql`SELECT 1 FROM campus.accounts WHERE code=${c.code} AND name=${c.name} AND type=${c.type}`,
      )
      if (!same.rowCount) throw new Problem(409, 'An account already uses this code or name.')
    }
    return { ok: true }
  }
  const [old] = (
    await tx.execute(sql`SELECT system,version FROM campus.accounts WHERE code=${c.code}`)
  ).rows
  if (!old) throw missing()
  if (old.system && !c.active)
    throw invalid('CampusWeave posts to this account, so it must stay active.')
  const saved =
    await tx.execute(sql`UPDATE campus.accounts SET name=${c.name},active=${c.active},version=version+1
    WHERE code=${c.code} AND version=${c.version}`)
  if (!saved.rowCount) throw conflict()
  return { ok: true }
}

export async function postJournal(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = journalCommand.parse(input)
  const total = (side: 'debit' | 'credit') => c.lines.reduce((sum, line) => sum + line[side], 0)
  if (total('debit') !== total('credit')) throw invalid('Total debits and credits must match.')
  const request = { id: c.requestId, hash: digest('journal', c) }
  await lockLedger(tx)
  const previous = await replayed(tx, request)
  if (previous) return { id: previous }
  await checkPostingDate(tx, c.posted)
  const controlled = c.lines.find((line) => controlledAccounts[line.account])
  if (controlled) throw invalid(controlledAccounts[controlled.account] + ' Choose another account.')
  const active = new Set(
    (await tx.execute(sql`SELECT code FROM campus.accounts WHERE active`)).rows.map((r) => r.code),
  )
  if (c.lines.some((line) => !active.has(line.account)))
    throw invalid('Choose an active account for every line.')
  const branches = new Map<string | null | undefined, string | null>()
  for (const { branchId } of c.lines)
    if (!branches.has(branchId)) branches.set(branchId, await costBranch(tx, branchId))
  const { posted, memo } = c
  const lines = c.lines.map(({ branchId, ...line }) => ({
    ...line,
    branch: branches.get(branchId) ?? null,
  }))
  return { id: await post(tx, { kind: 'Journal', posted, memo, branch: null, lines, request }) }
}

export async function reverseJournal(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const id = validId.parse(key).toLowerCase()
  const c = reversalCommand.parse(input)
  const request = { id: c.requestId, hash: digest('reverse journal', id, c) }
  await lockLedger(tx)
  const previous = await replayed(tx, request)
  if (previous) return { id: previous }
  const [entry] = (
    await tx.execute(sql`SELECT e.kind,EXISTS(SELECT FROM campus.journal_entries r
      WHERE (r.school_id,r.reverses)=(e.school_id,e.id)) AS reversed FROM campus.journal_entries e WHERE e.id=${id}`)
  ).rows
  if (!entry) throw missing()
  if (entry.kind !== 'Journal')
    throw new Problem(
      409,
      'Correct this entry from the record that created it, such as a bill, payment or stock entry.',
    )
  if (entry.reversed) throw new Problem(409, 'This journal is already reversed.')
  return { id: await reverse(tx, id, c.reason, request) }
}

// Move the year's income and expenses into the general fund, then lock the year.
export async function closeYear(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  await needsWholeSchool(
    tx,
    'Closing a year covers every branch. Ask someone who works at all of them.',
  )
  if (!/^20\d\d$/.test(key)) throw invalid('Choose a financial year.')
  const year = Number(key)
  const c = closeYearCommand.parse(input)
  const request = { id: c.requestId, hash: digest('close', year, c) }
  await lockLedger(tx)
  const previous = await replayed(tx, request)
  if (previous) return { id: previous }
  if (year >= fiscalYear(await schoolToday(tx)))
    throw invalid('A financial year can be closed after it ends on 31 March.')
  const { rows: balances } =
    await tx.execute(sql`SELECT e.year,l.account,l.branch_id,sum(l.debit-l.credit)::float8 AS balance
      FROM campus.journal_lines l JOIN campus.journal_entries e ON (e.school_id,e.id)=(l.school_id,l.entry_id)
      JOIN campus.accounts a ON (a.school_id,a.code)=(l.school_id,l.account)
      JOIN campus.fiscal_years y ON (y.school_id,y.year)=(e.school_id,e.year)
      WHERE e.year<=${year} AND y.closing_entry IS NULL AND a.type IN ('Income','Expense')
      GROUP BY e.year,l.account,l.branch_id HAVING sum(l.debit-l.credit)<>0 ORDER BY e.year,l.account,l.branch_id`)
  if (balances.length && Number(balances[0].year) < year)
    throw new Problem(409, `Close ${fiscalLabel(Number(balances[0].year))} first.`)
  if (!balances.length)
    throw new Problem(409, 'This financial year has no open income or expenses to close.')
  const side = (account: string, amount: number, branch: string | null): Line =>
    amount > 0 ? { account, debit: amount, branch } : { account, credit: -amount, branch }
  const parts = balances.map((row) => ({
    account: String(row.account),
    branch: row.branch_id as string | null,
    amount: Number(row.balance),
  }))
  const lines = parts.map((x) => side(x.account, -x.amount, x.branch))
  for (const x of byBranch(parts)) lines.push(side(generalFund, x.amount, x.branch))
  const entry = await post(tx, {
    kind: 'Year close',
    posted: `${year + 1}-03-31`,
    memo: 'Close financial year ' + fiscalLabel(year),
    branch: null,
    lines,
    request,
  })
  const closed = await tx.execute(
    sql`UPDATE campus.fiscal_years SET closing_entry=${entry} WHERE year=${year} AND closing_entry IS NULL`,
  )
  if (!closed.rowCount) throw conflict()
  return { id: entry }
}
