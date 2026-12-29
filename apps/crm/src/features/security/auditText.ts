import { classTitle, type AuditEntry } from '@campus/contracts'
import { exactMoney, pretty } from '@campus/workspace/lib/format'

// What the tables of the audit log are called in a school.
const things: Record<string, string> = {
  accounts: 'account in the books',
  ai_settings: 'AI settings',
  annual_enrolments: 'class of a student',
  branches: 'branch',
  crm_settings: 'CRM settings',
  employee_background: 'staff background',
  employee_details: 'staff details',
  employee_documents: 'staff document',
  employee_moves: 'staff job history',
  employee_pay_details: 'staff bank and tax numbers',
  employees: 'staff record',
  enquiries: 'lead',
  enquiry_answers: 'enquiry answer',
  fee_bills: 'fee bill',
  fee_payments: 'fee payment',
  fee_plans: 'fee plan',
  guardians: 'guardian',
  journal_entries: 'journal entry',
  lead_imports: 'lead upload',
  memberships: 'team member',
  notices: 'notice',
  onboarding_matches: 'student match',
  pay_runs: 'payroll',
  payment_settings: 'online payment settings',
  photos: 'photo',
  portal_logins: 'family sign-in',
  report_cards: 'report card',
  salaries: 'salary',
  sale_products: 'uniform or book',
  school_logos: 'school logo',
  school_profiles: 'school profile',
  staff_branches: 'branch of a staff member',
  staff_leave: 'staff leave',
  stock_items: 'stock item',
  student_guardians: 'link between student and guardian',
  student_leave: 'student leave',
  student_returns: 'returning student',
  students: 'student',
  supplier_payments: 'supplier payment',
  visits: 'school visit',
}
// Columns whose own name would puzzle a reader.
const labels: Record<string, string> = {
  access_role: 'role',
  due: 'due date',
  memo: 'for',
  grade: 'class',
  posted: 'date',
  user_id: 'username',
}
const names = ['name', 'display_name', 'student', 'title', 'voucher', 'label', 'memo']
const paise = new Set(['fee_bills', 'fee_payments', 'supplier_payments', 'pay_runs'])
const amounts = new Set(['amount', 'gross', 'deductions', 'net'])
// The number of a journal entry says these already.
const repeated = new Set(['year', 'number', 'series'])
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/
const text = (value: unknown) => (value == null ? '' : String(value))
const latest = (value: unknown) => text(Array.isArray(value) ? value[1] : value)

function show(entity: string, key: string, value: unknown) {
  const v = text(value)
  if (!v) return 'empty'
  if (v === 'true') return 'yes'
  if (v === 'false') return 'no'
  if (key === 'grade' && Number(v)) return classTitle(Number(v))
  if (paise.has(entity) && amounts.has(key) && /^\d+$/.test(v)) return exactMoney(Number(v))
  if (/^\d{4}-\d\d-\d\d$/.test(v)) return pretty(v, true)
  return v
}

// A record change as a person would say it: what kind of record, which one, and the values that mean
// something. Internal numbers stay in the download, where they help to trace a record.
export function recordText({ entity, record, about, detail, action }: AuditEntry) {
  const kind = entity ?? ''
  const nameKey = names.find((key) => latest(detail[key]))
  const who = latest(detail.user_id) || (record && !uuid.test(record) ? record : '')
  const name = nameKey ? latest(detail[nameKey]) : ''
  const title =
    kind === 'accounts' && detail.code
      ? `${latest(detail.code)} ${name}`
      : kind === 'memberships' && name && who
        ? `${name} (${who})`
        : name && about && name !== about
          ? `${about}, ${name}`
          : name || about || who
  const lines = Object.entries(detail)
    .filter(([key, value]) => {
      const changed = Array.isArray(value)
      const v = latest(value)
      if (kind === 'journal_entries' && repeated.has(key)) return false
      if (key === 'id' || key.endsWith('_id') || uuid.test(v)) return false
      if (!changed)
        return (
          !!v &&
          key !== nameKey &&
          !/^[[{]/.test(v) &&
          key !== 'system' &&
          key !== 'code' &&
          !(key === 'active' && v === 'true')
        )
      return true
    })
    .map(([key, value]) => {
      const label = labels[key] ?? key.replace(/_/g, ' ')
      if (!Array.isArray(value)) return `${label}: ${show(kind, key, value)}`
      if (value.some((v) => /^[[{]/.test(text(v)))) return `${label} changed`
      return `${label}: ${show(kind, key, value[0])} → ${show(kind, key, value[1])}`
    })
  return {
    what: `${action} ${things[kind] ?? kind.replace(/_/g, ' ')}`,
    // Without a name, the start of the record's number still tells two of them apart.
    title: title || (record ? 'Record ' + record.slice(0, 8) : ''),
    lines,
  }
}
