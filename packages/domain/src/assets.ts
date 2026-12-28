import {
  assetCommand,
  assetDetails,
  assetQuery,
  depreciationCommand,
  disposalCommand,
  id as validId,
  reversalCommand,
  type AssetRegister,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import { costBranch, needsWholeSchool, wholeSchool } from './branches'
import { conflict } from './conflict'
import {
  assetResult,
  bank,
  byBranch,
  checkPostingDate,
  depreciation,
  digest,
  equipment,
  generalFund,
  lockLedger,
  post,
  replayed,
  reverse,
  schoolToday,
  wornOut,
} from './ledger'

const key = (value: string) => validId.parse(value).toLowerCase()
const monthEnd = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0))
    .toISOString()
    .slice(0, 10)
const monthBefore = (day: string) =>
  new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 2, 1))
    .toISOString()
    .slice(0, 7)

// Depreciation posted here and still standing.
const charged = sql`coalesce((SELECT sum(d.amount) FROM campus.depreciation_lines d
  JOIN campus.depreciation_runs r ON (r.school_id,r.id)=(d.school_id,d.run_id)
  WHERE (d.school_id,d.asset_id)=(a.school_id,a.id) AND r.reversal_entry IS NULL),0)::float8`

// Straight line by whole months, counting the month the asset arrived. Includes any missed earlier.
async function amountsDue(tx: Tx, month: string) {
  const { rows } =
    await tx.execute(sql`SELECT a.id,a.code,a.name,to_char(a.acquired,'YYYY-MM') AS first,a.cost::float8,a.salvage::float8,
      a.life_months,a.opening::float8,a.branch_id,${charged} AS charged FROM campus.assets a
      WHERE a.status='In use' AND a.life_months IS NOT NULL AND a.acquired<=${monthEnd(month)}::date ORDER BY a.number`)
  const count = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5))
  return rows.flatMap((row) => {
    const life = Number(row.life_months)
    const months = Math.min(life, count(month) - count(String(row.first)) + 1)
    const due =
      Math.round(((Number(row.cost) - Number(row.salvage)) * months) / life) -
      Number(row.opening) -
      Number(row.charged)
    return due > 0
      ? [
          {
            id: String(row.id),
            code: String(row.code),
            name: String(row.name),
            amount: due,
            branch: row.branch_id as string | null,
          },
        ]
      : []
  })
}

const latestRun = async (tx: Tx) =>
  (
    await tx.execute(sql`SELECT id,to_char(upto,'YYYY-MM') AS month FROM campus.depreciation_runs
      WHERE reversal_entry IS NULL ORDER BY upto DESC LIMIT 1`)
  ).rows[0]

export async function assets(tx: Tx, input: unknown): Promise<AssetRegister> {
  await requireAccess(tx, 'fees')
  const today = await schoolToday(tx)
  const { month = monthBefore(today) } = assetQuery.parse(input)
  const { rows } =
    await tx.execute(sql`SELECT a.id,a.code,a.name,a.location,a.acquired::text,a.cost::float8,a.salvage::float8,
      a.life_months AS life,a.opening+${charged} AS depreciated,${charged}>0 AS posted,a.status,a.disposed::text,
      a.proceeds::float8,s.name AS supplier,a.version,a.branch_id AS branch
    FROM campus.assets a LEFT JOIN campus.supplier_bills b ON (b.school_id,b.id)=(a.school_id,a.bill_id)
    LEFT JOIN campus.suppliers s ON (s.school_id,s.id)=(b.school_id,b.supplier_id)
    WHERE a.status<>'Cancelled' ORDER BY a.status='In use' DESC,a.number`)
  // A month of depreciation covers the whole school.
  const whole = await wholeSchool(tx)
  const { rows: runs } =
    await tx.execute(sql`SELECT r.id,to_char(r.upto,'YYYY-MM') AS month,r.assets,r.total::float8,e.voucher
      FROM campus.depreciation_runs r JOIN campus.journal_entries e ON (e.school_id,e.id)=(r.school_id,r.entry_id)
      WHERE r.reversal_entry IS NULL AND ${whole} ORDER BY r.upto DESC`)
  const open = whole && monthEnd(month) <= today && (!runs.length || month > String(runs[0].month))
  return {
    today,
    month,
    assets: rows,
    due: open ? await amountsDue(tx, month) : [],
    runs: runs.map((run, i) => ({ ...run, undoable: !i })),
  } as unknown as AssetRegister
}

function checkAmounts(cost: number, salvage: number, opening: number) {
  if (salvage > cost) throw invalid('The value at the end cannot be more than the cost.')
  if (opening > cost - salvage)
    throw invalid('Earlier depreciation cannot be more than the cost less the value at the end.')
}

// Brings something the school already owns into the register and the accounts.
export async function addAsset(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = assetCommand.parse(input)
  const request = { id: c.id, hash: digest('asset', c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { id: c.id }
  checkAmounts(c.cost, c.salvage, c.opening)
  if (c.acquired > c.posted) throw invalid('Choose an entry date on or after the purchase date.')
  await checkPostingDate(tx, c.posted)
  const lines = [
    { account: equipment, debit: c.cost, credit: 0 },
    { account: wornOut, debit: 0, credit: c.opening },
    { account: generalFund, debit: 0, credit: c.cost - c.opening },
  ]
  const branch = await costBranch(tx, c.branchId)
  const entry = await post(tx, {
    kind: 'Asset',
    posted: c.posted,
    branch,
    memo: 'Already owned: ' + c.name,
    lines: lines.filter((line) => line.debit || line.credit),
    request,
  })
  await tx.execute(sql`INSERT INTO campus.assets(school_id,id,number,name,location,acquired,cost,salvage,life_months,opening,entry_id,branch_id)
    VALUES(campus.school_ctx(),${c.id},campus.last_asset_number()+1,${c.name},${c.location},${c.acquired},
      ${c.cost},${c.salvage},${c.life},${c.opening},${entry},${branch})`)
  return { id: c.id }
}

async function readAsset(tx: Tx, value: string) {
  const id = key(value)
  const [asset] = (
    await tx.execute(sql`SELECT a.code,a.name,a.location,a.acquired::text,a.cost::float8,a.salvage::float8,a.life_months AS life,
      a.opening::float8,a.status,a.disposal_entry,a.version,a.branch_id AS branch,${charged} AS charged FROM campus.assets a WHERE a.id=${id}`)
  ).rows
  if (!asset || asset.status === 'Cancelled') throw missing()
  return { ...asset, id } as typeof asset & { id: string }
}

export async function saveAsset(tx: Tx, value: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = assetDetails.parse(input)
  await lockLedger(tx)
  const old = await readAsset(tx, value)
  const branch =
    c.branchId === undefined || c.branchId === old.branch
      ? (old.branch as string | null)
      : await costBranch(tx, c.branchId)
  const terms = old.salvage === c.salvage && old.life === c.life
  if (
    terms &&
    old.name === c.name &&
    old.location === c.location &&
    old.branch === branch &&
    [c.version, c.version + 1].includes(Number(old.version))
  )
    return { ok: true }
  if (old.version !== c.version) throw conflict()
  if (!terms && old.status !== 'In use') throw new Problem(409, 'This asset is no longer in use.')
  if (!terms && old.charged)
    throw new Problem(409, 'Depreciation is already posted, so the life and end value are fixed.')
  checkAmounts(Number(old.cost), c.salvage, Number(old.opening))
  await tx.execute(sql`UPDATE campus.assets SET name=${c.name},location=${c.location},salvage=${c.salvage},life_months=${c.life},
    branch_id=${branch},    version=version+1 WHERE id=${old.id}`)
  return { ok: true }
}

// Takes the asset out of the accounts. Anything not recovered is a loss.
export async function disposeAsset(tx: Tx, value: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = disposalCommand.parse(input)
  const request = { id: c.id, hash: digest('dispose', key(value), c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { ok: true }
  const asset = await readAsset(tx, value)
  if (asset.status !== 'In use') throw new Problem(409, 'This asset is no longer in use.')
  if (asset.version !== c.version) throw conflict()
  await checkPostingDate(tx, c.posted)
  if (c.posted < String(asset.acquired))
    throw invalid('Choose a date on or after the purchase date.')
  const run = await latestRun(tx)
  if (asset.charged && run && c.posted < monthEnd(String(run.month)))
    throw invalid('Choose a date on or after the last month of depreciation.')
  const proceeds = c.how === 'Sold' ? c.proceeds : 0
  const worn = Number(asset.opening) + Number(asset.charged)
  const loss = Number(asset.cost) - worn - proceeds
  const lines = [
    { account: c.how === 'Sold' ? bank[c.method] : bank.Cash, debit: proceeds, credit: 0 },
    { account: wornOut, debit: worn, credit: 0 },
    { account: assetResult, debit: Math.max(0, loss), credit: Math.max(0, -loss) },
    { account: equipment, debit: 0, credit: Number(asset.cost) },
  ]
  const entry = await post(tx, {
    kind: 'Asset',
    posted: c.posted,
    memo: `${c.how}: ${asset.code} ${asset.name}`,
    branch: asset.branch as string | null,
    lines: lines.filter((line) => line.debit || line.credit),
    request,
  })
  await tx.execute(sql`UPDATE campus.assets SET status=${c.how},disposed=${c.posted},proceeds=${proceeds},disposal_entry=${entry},
    version=version+1 WHERE id=${asset.id}`)
  return { ok: true }
}

export async function undoDisposal(tx: Tx, value: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = reversalCommand.parse(input)
  const request = { id: c.requestId, hash: digest('undo disposal', key(value), c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { ok: true }
  const asset = await readAsset(tx, value)
  if (!asset.disposal_entry) throw new Problem(409, 'This asset is in use.')
  await reverse(tx, String(asset.disposal_entry), c.reason, request)
  await tx.execute(sql`UPDATE campus.assets SET status='In use',disposed=NULL,proceeds=NULL,disposal_entry=NULL,
    version=version+1 WHERE id=${asset.id}`)
  return { ok: true }
}

const everyBranch = (tx: Tx) =>
  needsWholeSchool(tx, 'Depreciation covers every branch. Ask someone who works at all of them.')

export async function postDepreciation(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  await everyBranch(tx)
  const c = depreciationCommand.parse(input)
  const request = { id: c.id, hash: digest('depreciation', c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { id: c.id }
  const upto = monthEnd(c.month)
  if (upto > (await schoolToday(tx))) throw invalid('Choose a month that has ended.')
  await checkPostingDate(tx, upto)
  const last = await latestRun(tx)
  if (last && c.month <= String(last.month))
    throw new Problem(409, 'Depreciation is already posted for this month or a later one.')
  const due = await amountsDue(tx, c.month)
  const total = due.reduce((sum, row) => sum + row.amount, 0)
  if (due.length !== c.assets || total !== c.total)
    throw new Problem(409, 'The depreciation figures have changed. Refresh and check them again.')
  const entry = await post(tx, {
    kind: 'Depreciation',
    posted: upto,
    memo: `Depreciation to ${upto.split('-').reverse().join('/')}`,
    branch: null,
    lines: byBranch(due).flatMap(({ branch, amount }) => [
      { account: depreciation, debit: amount, branch },
      { account: wornOut, credit: amount, branch },
    ]),
    request,
  })
  await tx.execute(sql`INSERT INTO campus.depreciation_runs(school_id,id,upto,assets,total,entry_id)
    VALUES(campus.school_ctx(),${c.id},${upto},${due.length},${total},${entry})`)
  await tx.execute(sql`INSERT INTO campus.depreciation_lines(school_id,run_id,asset_id,amount)
    SELECT campus.school_ctx(),${c.id}::uuid,x.id,x.amount FROM jsonb_to_recordset(${JSON.stringify(due)}::jsonb) x(id uuid,amount bigint)`)
  return { id: c.id }
}

export async function undoDepreciation(tx: Tx, value: string, input: unknown) {
  await requireAccess(tx, 'payment')
  await everyBranch(tx)
  const id = key(value)
  const c = reversalCommand.parse(input)
  const request = { id: c.requestId, hash: digest('undo depreciation', id, c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { ok: true }
  const [run] = (
    await tx.execute(
      sql`SELECT entry_id,reversal_entry FROM campus.depreciation_runs WHERE id=${id}`,
    )
  ).rows
  if (!run) throw missing()
  if (run.reversal_entry) throw new Problem(409, 'This depreciation is already reversed.')
  if ((await latestRun(tx))?.id !== id)
    throw new Problem(409, 'Reverse the latest month of depreciation first.')
  const gone =
    await tx.execute(sql`SELECT 1 FROM campus.depreciation_lines d JOIN campus.assets a ON (a.school_id,a.id)=(d.school_id,d.asset_id)
      WHERE d.run_id=${id} AND a.status<>'In use'`)
  if (gone.rowCount)
    throw new Problem(409, 'An asset in this month was sold or scrapped. Undo that first.')
  const entry = await reverse(tx, String(run.entry_id), c.reason, request)
  await tx.execute(sql`UPDATE campus.depreciation_runs SET reversal_entry=${entry} WHERE id=${id}`)
  return { ok: true }
}
