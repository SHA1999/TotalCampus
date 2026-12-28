import {
  previousDueCommand,
  previousDuesLabel,
  type ImportResult,
  type ParsedImport,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import { chargeStudents, earlierIssue } from './billing'
import { cell, csvDate } from './csvCells'
import { checkPostingDate, digest, generalFund, lockLedger } from './ledger'

type Due = { enrolment: string; studentId: string; label: string; amount: number; due: string }

// Catches a mistyped year. Dues from before can be years old, but not decades.
export const oddDueDate = (due: string, posted: string) => {
  const years = Number(due.slice(0, 4)) - Number(posted.slice(0, 4))
  return years < -10 || years > 1
}

async function record(
  tx: Tx,
  c: { requestId: string; hash: string; posted: string; label: string; dues: Due[] },
) {
  return chargeStudents(tx, {
    ...c,
    // Each bill keeps the day it was due. The batch itself has only the day it is entered for.
    due: c.posted,
    memo: 'Owed before the school started here',
    service: 'Previous',
    pupils: c.dues.map((x) => ({
      id: x.enrolment,
      studentId: x.studentId,
      label: x.label,
      due: x.due,
      items: [{ name: x.label, account: generalFund, amount: x.amount }],
    })),
  })
}

const already = (label: string) => `This student already has previous dues called ${label}.`
// The newest enrolment, also of a student who has left and still owes.
const students = sql`SELECT s.id,s.name,a.id AS enrolment,
    campus.admission_label(x.admission_no,s.own_admission_no) AS number
  FROM campus.students s JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
  CROSS JOIN LATERAL (SELECT a.id FROM campus.annual_enrolments a WHERE (a.school_id,a.student_id)=(s.school_id,s.id)
    ORDER BY a.active DESC,a.created DESC,a.id LIMIT 1) a`

export async function addPreviousDue(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = previousDueCommand.parse(input)
  const hash = digest('previous due', c)
  await lockLedger(tx)
  const earlier = await earlierIssue(tx, c.requestId, hash)
  if (earlier) return earlier
  await checkPostingDate(tx, c.posted)
  if (oddDueDate(c.due, c.posted)) throw invalid('Check the year of the due date.')
  const [student] = (await tx.execute(sql`${students} WHERE s.id=${c.studentId}`)).rows
  if (!student) throw missing()
  const twice = await tx.execute(sql`SELECT FROM campus.fee_bills WHERE student_id=${c.studentId}
    AND service='Previous' AND lower(label)=lower(${c.label}) AND cancel_entry IS NULL`)
  if (twice.rowCount) throw new Problem(409, already(c.label))
  const { label, amount, due, studentId } = c
  const dues = [{ enrolment: String(student.enrolment), studentId, label, amount, due }]
  return record(tx, { ...c, hash, dues })
}

// Rupees as people write them: 12000, 12,000.50 or ₹12,000.
function paise(value: string) {
  const plain = value.replace(/[₹,\s]/g, '')
  return /^\d{1,8}(\.\d{1,2})?$/.test(plain) ? Math.round(Number(plain) * 100) : 0
}

// Every row is checked before any is saved, as for the other files.
export async function importPreviousDues(tx: Tx, c: ParsedImport): Promise<ImportResult> {
  await requireAccess(tx, 'payment')
  if (!c.posted) throw invalid('Choose the date of these balances.')
  const { posted } = c
  const hash = digest('previous dues file', posted, c.rows)
  await lockLedger(tx)
  const total = c.rows.length
  const earlier = await earlierIssue(tx, c.requestId, hash)
  if (earlier) return { total, valid: total, errors: [], saved: earlier.students }
  await checkPostingDate(tx, posted)
  const numbers = c.rows.map((raw) => cell(raw, 'admissionNo').toUpperCase())
  const { rows: found } = await tx.execute(
    sql`SELECT * FROM (${students}) s WHERE upper(number)=ANY(${sql.param(numbers)}::text[])`,
  )
  const byNumber = new Map(found.map((s) => [String(s.number).toUpperCase(), s]))
  const { rows: old } = await tx.execute(
    sql`SELECT student_id,lower(label) AS label FROM campus.fee_bills WHERE service='Previous' AND cancel_entry IS NULL`,
  )
  const saved = new Set(old.map((b) => `${b.student_id}|${b.label}`))
  const inFile = new Set<string>()
  const errors: ImportResult['errors'] = []
  const dues: Due[] = []
  const words = (name: string) => name.toLowerCase().split(/\s+/).join(' ')
  c.rows.forEach((raw, i) => {
    const problems: string[] = []
    const student = byNumber.get(numbers[i])
    const name = cell(raw, 'student')
    const label = cell(raw, 'for') || previousDuesLabel
    const amount = paise(cell(raw, 'amount'))
    const written = cell(raw, 'dueDate')
    const due = written ? csvDate(written) : posted
    if (!numbers[i]) problems.push('admission number is missing')
    else if (!student) problems.push(`no student has admission number ${numbers[i]}`)
    else if (name && words(name) !== words(String(student.name)))
      problems.push(`${numbers[i]} is ${student.name}, not ${name}`)
    if (!amount) problems.push('amount must be in rupees, such as 12000 or 12000.50')
    if (!due) problems.push('due date is not a valid date')
    else if (oddDueDate(due, posted)) problems.push('check the year of the due date')
    if (label.length > 60) problems.push('for must be up to 60 characters')
    const key = student ? `${student.id}|${label.toLowerCase()}` : ''
    if (key && saved.has(key)) problems.push(already(label).slice(0, -1))
    if (key && inFile.has(key))
      problems.push(`this student repeats in the file with the same dues, ${label}`)
    inFile.add(key)
    if (problems.length) errors.push({ row: i + 2, message: problems.join('; ') })
    else
      dues.push({
        enrolment: String(student!.enrolment),
        studentId: String(student!.id),
        label,
        amount,
        due,
      })
  })
  const result = { total, valid: dues.length, errors, saved: 0 }
  if (!c.commit) return result
  if (errors.length)
    throw new Problem(400, 'Fix the rows with errors, or remove them, before importing.')
  const { requestId } = c
  const { students: n } = await record(tx, {
    requestId,
    hash,
    posted,
    label: previousDuesLabel,
    dues,
  })
  return { ...result, saved: n }
}
