'use client'
import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Payroll, Salary, SalaryCommand } from '@campus/contracts'
import { Button, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import {
  ActionDialog,
  rupeeInput,
  toPaise,
  toRupees,
} from '@campus/workspace/features/forms/shared'
import { exactMoney } from '@campus/workspace/lib/format'
import { monthLabel } from './PrintPayslips'

type Row = { key: number; name: string; kind: 'Earning' | 'Deduction'; amount: string }
const rowsFrom = (salary?: Salary): Row[] =>
  (salary?.lines ?? [{ name: 'Basic pay', kind: 'Earning' as const, amount: 0 }]).map(
    (line, key) => ({ ...line, key, amount: line.amount ? toRupees(line.amount) : '' }),
  )

export function SalaryDialog({
  person,
  months,
  month,
  close,
  done,
}: {
  person: Payroll['salaries'][number]
  months: string[]
  month: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [starts, setStarts] = useState(month)
  // A later month starts from the salary that applies then.
  const applies = (at: string) => person.history.find((s) => s.starts <= at)
  const [rows, setRows] = useState(() => rowsFrom(applies(month)))
  const next = useRef(100)
  const change = (key: number, fields: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...fields } : row)))
  const total = (kind: Row['kind']) =>
    rows.reduce((sum, r) => sum + (r.kind === kind ? toPaise(r.amount) || 0 : 0), 0)
  return (
    <ActionDialog
      title={'Salary for ' + person.name}
      action="Save salary"
      close={close}
      submit={async () => {
        const body = {
          employeeId: person.employeeId,
          starts,
          version: person.history.find((s) => s.starts === starts)?.version ?? 0,
          lines: rows.map((r) => ({ name: r.name, kind: r.kind, amount: toPaise(r.amount) })),
        } satisfies SalaryCommand
        await request('hrms/salaries', token, body)
        done()
      }}
    >
      <label className="full">
        Applies from
        <Select
          label="Applies from"
          value={starts}
          options={months.map((m) => ({ value: m, label: monthLabel(m) }))}
          onChange={(value) => {
            setStarts(value)
            setRows(rowsFrom(applies(value)))
          }}
        />
        <small>
          Earnings are reduced for unpaid days. Deductions stay the same every month. Work out PF,
          ESI and TDS yourself and enter the amounts.
        </small>
      </label>
      <div className="full finance-lines">
        {rows.map((row, i) => (
          <div className="finance-line" key={row.key} role="group" aria-label={`Line ${i + 1}`}>
            <label>
              Name
              <input
                required
                minLength={2}
                maxLength={60}
                value={row.name}
                onChange={(event) => change(row.key, { name: event.target.value })}
              />
            </label>
            <label>
              Type
              <Select
                label="Type"
                value={row.kind}
                options={['Earning', 'Deduction']}
                onChange={(kind) => change(row.key, { kind: kind as Row['kind'] })}
              />
            </label>
            <label>
              Amount (₹)
              <input
                {...rupeeInput}
                required
                value={row.amount}
                onChange={(event) => change(row.key, { amount: event.target.value })}
              />
            </label>
            <button
              type="button"
              className="icon"
              aria-label={`Remove line ${i + 1}`}
              disabled={rows.length === 1}
              onClick={() => setRows(rows.filter((x) => x.key !== row.key))}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={rows.length >= 20}
            onClick={() =>
              setRows([...rows, { key: next.current++, name: '', kind: 'Deduction', amount: '' }])
            }
          >
            <Plus size={16} /> Add line
          </Button>
        </div>
        <div className="finance-total">
          <span>Full month</span>
          <span>
            {exactMoney(total('Earning'))} less {exactMoney(total('Deduction'))} ={' '}
            {exactMoney(total('Earning') - total('Deduction'))}
          </span>
        </div>
      </div>
    </ActionDialog>
  )
}
