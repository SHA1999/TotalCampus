'use client'
import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { grades, type FeePlan, type FeePlanCommand, type IssueBills } from '@campus/contracts'
import { Button, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { exactMoney } from '@campus/workspace/lib/format'
import {
  academicLabel,
  ActionDialog,
  rupeeInput,
  toPaise,
} from '@campus/workspace/features/forms/shared'

type Row = { key: number; name: string; account: string; amount: string }

export function PlanDialog({
  accounts,
  today,
  close,
  done,
}: {
  accounts: { code: string; name: string }[]
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const next = useRef(1)
  const first = accounts[0]?.code ?? ''
  const [rows, setRows] = useState<Row[]>([{ key: 0, name: '', account: first, amount: '' }])
  const change = (key: number, fields: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...fields } : row)))
  const total = rows.reduce((sum, row) => sum + (toPaise(row.amount) || 0), 0)
  // Schools here start the academic year in April.
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
  return (
    <ActionDialog
      title="New fee plan"
      action="Create fee plan"
      close={close}
      disabled={!first}
      submit={async (form, id) => {
        const body = {
          id,
          name: String(form.get('name')),
          year: Number(form.get('year')),
          grade: Number(form.get('grade')),
          items: rows.map((row) => ({
            name: row.name,
            account: row.account,
            amount: toPaise(row.amount),
          })),
        }
        await request('erp/fee-plans', token, body satisfies FeePlanCommand)
        done()
      }}
    >
      <label className="full">
        Plan name
        <input name="name" required minLength={2} maxLength={80} placeholder="Day scholar" />
      </label>
      <label>
        Academic year
        <input name="year" type="number" required min={2000} max={2100} defaultValue={year} />
        <small>Starting year, e.g. 2026 for 2026–27.</small>
      </label>
      <label>
        Class
        <Select
          name="grade"
          label="Class"
          options={grades.map((label, i) => ({ label, value: String(i + 1) }))}
        />
      </label>
      <div className="full finance-lines">
        {rows.map((row, i) => (
          <div className="finance-line" key={row.key} role="group" aria-label={`Fee ${i + 1}`}>
            <label>
              Fee
              <input
                required
                minLength={2}
                maxLength={80}
                placeholder="Tuition"
                value={row.name}
                onChange={(event) => change(row.key, { name: event.target.value })}
              />
            </label>
            <label>
              Income account
              <Select
                label="Income account"
                options={accounts.map(({ code, name }) => ({ value: code, label: name }))}
                value={row.account}
                onChange={(account) => change(row.key, { account })}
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
              aria-label={`Remove fee ${i + 1}`}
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
              setRows([...rows, { key: next.current++, name: '', account: first, amount: '' }])
            }
          >
            <Plus size={16} /> Add fee
          </Button>
        </div>
      </div>
      <div className="full finance-total">
        <span>Total for each student</span>
        <strong>{exactMoney(total)}</strong>
      </div>
      <p className="full finance-copy">
        Charges are fixed once the plan is created. To change them, archive the plan and create
        another.
      </p>
    </ActionDialog>
  )
}

export function IssueDialog({
  plan,
  today,
  close,
  done,
}: {
  plan: FeePlan
  today: string
  close: () => void
  done: (students: number) => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title="Issue bills"
      action="Issue bills"
      close={close}
      disabled={!plan.students}
      submit={async (form, requestId) => {
        const body = {
          requestId,
          label: String(form.get('label')),
          posted: String(form.get('posted')),
          due: String(form.get('due')),
        }
        const result = await request<{ students: number }>(
          `erp/fee-plans/${plan.id}/issue`,
          token,
          body satisfies IssueBills,
        )
        done(result.students)
      }}
    >
      <p className="full finance-copy">
        {plan.students
          ? `${plan.name} charges ${exactMoney(plan.total)} to each of the ${plan.students} students in Class ${plan.grade}, ${academicLabel(plan.year)}. Anyone who already has a bill with this name is skipped.`
          : `No students are placed in Class ${plan.grade}, ${academicLabel(plan.year)} yet. Place them from Students first.`}
      </p>
      <label className="full">
        Term or month
        <input name="label" required maxLength={60} placeholder="Term 1" />
      </label>
      <DatePicker label="Bill date" name="posted" required today={today} defaultValue={today} />
      <DatePicker label="Due date" name="due" required today={today} defaultValue={today} />
    </ActionDialog>
  )
}
