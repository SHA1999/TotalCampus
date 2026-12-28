import {
  id as validId,
  payDetailsCommand,
  type FullPayDetails,
  type MaskedPayDetails,
  type PayDetails,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import { fingerprint, seal, unseal } from './cipher'
import { conflict } from './conflict'
import { lockStaff } from './staff'

const empty: PayDetails = { holder: '', account: '', ifsc: '', pan: '', uan: '', esi: '' }

// The label ties the numbers to one person in one school, so a copied row cannot be opened as somebody else's.
async function labels(tx: Tx, person: string) {
  const [{ school }] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows
  return { record: `staff-pay:${school}:${person}`, mark: (kind: string) => `${kind}:${school}` }
}
async function read(tx: Tx, person: string) {
  const [row] = (
    await tx.execute(
      sql`SELECT sealed,bank_mark,version,updated FROM campus.employee_pay_details WHERE employee_id=${person}`,
    )
  ).rows
  if (!row) return null
  const { record } = await labels(tx, person)
  return {
    details: JSON.parse(unseal(record, row.sealed as Buffer).toString()) as PayDetails,
    bankMark: row.bank_mark as string | null,
    version: Number(row.version),
    updated: new Date(row.updated as string).toISOString(),
  }
}
const known = async (tx: Tx, person: string) => {
  const found = await tx.execute(sql`SELECT 1 FROM campus.employees WHERE id=${person}`)
  if (!found.rowCount) throw missing()
}

// Everything that a screen shows without asking for the full numbers. Row security decides who gets a row.
export async function maskedPayDetails(tx: Tx, person: string): Promise<MaskedPayDetails | null> {
  const row = await read(tx, person)
  if (!row) return null
  const { holder, account, ifsc, pan, uan, esi } = row.details
  const last = (text: string) => text && '•••• ' + text.slice(-4)
  return {
    holder,
    ifsc,
    account: last(account),
    pan: last(pan),
    uan: last(uan),
    esi: last(esi),
    updated: row.updated,
  }
}

// The full numbers, for an HR manager. The audit log names who looked, and at whom.
export async function showPayDetails(tx: Tx, key: string): Promise<FullPayDetails> {
  await requireAccess(tx, 'hrManage')
  const person = validId.parse(key).toLowerCase()
  await known(tx, person)
  const row = await read(tx, person)
  if (!row) return { ...empty, version: 0, shared: false }
  await tx.execute(sql`SELECT campus.log_pay_details_seen(${person})`)
  const [{ taken }] = (
    await tx.execute(
      sql`SELECT campus.pay_details_taken(${person},${row.bankMark},NULL,NULL,NULL) AS taken`,
    )
  ).rows
  return { ...row.details, version: row.version, shared: (taken as string[]).includes('bank') }
}

export async function savePayDetails(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'hrManage')
  const person = validId.parse(key).toLowerCase()
  const { version, ...c } = payDetailsCommand.parse(input)
  const bank = [c.holder, c.account, c.ifsc].filter(Boolean).length
  if (bank && bank < 3)
    throw invalid('Fill in the account holder, account number and IFSC, or none of them.')
  await lockStaff(tx)
  await known(tx, person)
  const old = await read(tx, person)
  const same =
    old && (Object.keys(c) as (keyof PayDetails)[]).every((name) => c[name] === old.details[name])
  if (same && [version, version + 1].includes(old.version)) return { id: person }
  if ((old?.version ?? 0) !== version) throw conflict()
  const { record, mark } = await labels(tx, person)
  const marked = (kind: string, value: string) => (value ? fingerprint(mark(kind), value) : null)
  const marks = {
    bank: marked('bank', c.account && `${c.ifsc}:${c.account}`),
    pan: marked('pan', c.pan),
    uan: marked('uan', c.uan),
    esi: marked('esi', c.esi),
  }
  const [{ taken }] = (
    await tx.execute(
      sql`SELECT campus.pay_details_taken(${person},${marks.bank},${marks.pan},${marks.uan},${marks.esi}) AS taken`,
    )
  ).rows
  // Two people can share a bank account, such as a married couple. The other numbers belong to one person.
  const [double] = (taken as string[]).filter((kind) => kind !== 'bank')
  if (double) throw new Problem(409, `Another staff member has this ${double}.`)
  const sealed = seal(record, Buffer.from(JSON.stringify(c)))
  await tx.execute(sql`INSERT INTO campus.employee_pay_details AS d(school_id,employee_id,sealed,bank_mark,pan_mark,uan_mark,esi_mark)
    VALUES(campus.school_ctx(),${person},${sealed},${marks.bank},${marks.pan},${marks.uan},${marks.esi})
    ON CONFLICT(school_id,employee_id) DO UPDATE SET sealed=excluded.sealed,bank_mark=excluded.bank_mark,
      pan_mark=excluded.pan_mark,uan_mark=excluded.uan_mark,esi_mark=excluded.esi_mark,version=d.version+1,updated=now()`)
  return { id: person }
}
