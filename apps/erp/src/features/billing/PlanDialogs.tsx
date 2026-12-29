'use client'
import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  classOptions,
  classTitle,
  equalShares,
  shopSales,
  type FeePlan,
  type FeePlanCommand,
  type IssueBills,
} from '@campus/contracts'
import { Button, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { branchOptions, useBranches } from '@campus/workspace/features/branches/Branches'
import { daysLater, evenly, spreadDates, termChoices, termNames, type Part } from './terms'
import '../shop/shop.css'
import { GstSelect, useGst } from './GstSelect'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import {
  academicLabel,
  ActionDialog,
  rupeeInput,
  toPaise,
  toRupees,
} from '@campus/workspace/features/forms/shared'

type Goods = { key: number; productId: string; quantity: string }
type Row = {
  key: number
  name: string
  account: string
  amount: string
  gst: number
  goods: Goods[]
}
// Percent with up to two decimals, stored as basis points.
const toShare = (percent: string) => Math.round(Number(percent || 0) * 100)

export function PlanDialog({
  accounts,
  products,
  today,
  start,
  close,
  done,
}: {
  accounts: { code: string; name: string }[]
  products: { id: string; name: string }[]
  today: string
  start?: { name: string; grade?: string; year?: string; branch?: string }
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const taxed = useGst()
  const { open, several, limited } = useBranches()
  const next = useRef(1)
  const yearInput = useRef<HTMLInputElement>(null)
  const first = accounts[0]?.code ?? ''
  const [rows, setRows] = useState<Row[]>([
    { key: 0, name: start?.name ?? '', account: first, amount: '', gst: 0, goods: [] },
  ])
  const [parts, setParts] = useState<Part[]>([])
  const changePart = (key: number, fields: Partial<Part>) =>
    setParts(parts.map((part) => (part.key === key ? { ...part, ...fields } : part)))
  const shares = parts.reduce((sum, part) => sum + toShare(part.value), 0)
  // Equal terms from April, or from next week when the year has begun.
  function inTerms(count: number) {
    if (count < 2) return setParts([])
    const start = Number(yearInput.current?.value) || year
    const first = [`${start}-04-10`, daysLater(today, 7)].sort()[1]
    const names = termNames(count, [])
    const dates = spreadDates(first, count, start)
    setParts(
      evenly(10_000, count, 1).map((share, i) => ({
        key: next.current++,
        label: names[i],
        due: dates[i],
        value: toRupees(share),
      })),
    )
  }
  const change = (key: number, fields: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...fields } : row)))
  const total = rows.reduce((sum, row) => sum + (toPaise(row.amount) || 0), 0)
  // Schools here start the academic year in April.
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
  return (
    <ActionDialog
      title="New fee plan"
      action="Create fee plan"
      size="wide"
      close={close}
      disabled={!first}
      submit={async (form, id) => {
        const body = {
          id,
          name: String(form.get('name')),
          year: Number(form.get('year')),
          grade: Number(form.get('grade')),
          branchId: String(form.get('branch') || '') || null,
          items: rows.map((row) => ({
            name: row.name,
            account: row.account,
            amount: toPaise(row.amount),
            gst: row.gst,
            goods: row.goods.map((x) => ({
              productId: x.productId,
              quantity: Number(x.quantity),
            })),
          })),
          instalments: parts.map((part) => ({
            label: part.label,
            due: part.due,
            share: toShare(part.value),
          })),
          lateFee: form.get('lateFee') ? toPaise(form.get('lateFee')) : null,
          lateAfter: form.get('lateFee') ? Number(form.get('lateAfter') || 0) : 0,
        }
        if (parts.length && shares !== 10_000)
          throw new Error('Instalment shares must add up to 100%.')
        await request('erp/fee-plans', token, body satisfies FeePlanCommand)
        done()
      }}
    >
      <label className="full">
        Plan name
        <input
          name="name"
          required
          minLength={2}
          maxLength={80}
          placeholder="Day scholar"
          defaultValue={start?.name}
        />
        <small>
          For the fee asked for at admission, use a name with the word Admission, e.g. Admission
          fee.
        </small>
      </label>
      <label>
        Academic year
        <input
          ref={yearInput}
          name="year"
          type="number"
          required
          min={2000}
          max={2100}
          defaultValue={start?.year ?? year}
        />
        <small>Starting year, e.g. 2026 for 2026–27.</small>
      </label>
      <label>
        Class
        <Select
          name="grade"
          label="Class"
          required
          defaultValue={start?.grade}
          placeholder="Select class"
          options={classOptions}
        />
      </label>
      {several && (
        <label className="full">
          Branch
          <Select
            name="branch"
            label="Branch"
            required={limited}
            defaultValue={
              open.find((b) => b.id === start?.branch)?.id ??
              (limited && open.length === 1 ? open[0].id : undefined)
            }
            placeholder={limited ? 'Select branch' : 'All branches'}
            options={[
              ...(limited ? [] : [{ value: '', label: 'All branches' }]),
              ...branchOptions(open),
            ]}
          />
          <small>
            A plan for one branch replaces a plan with the same name for all branches there.
          </small>
        </label>
      )}
      <div className="full finance-lines">
        {rows.map((row, i) => (
          <div
            className={'finance-line' + (taxed ? ' taxed' : '')}
            key={row.key}
            role="group"
            aria-label={`Fee ${i + 1}`}
          >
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
            {taxed && (
              <label>
                GST
                <GstSelect
                  label="GST"
                  value={row.gst}
                  onChange={(gst) => change(row.key, { gst })}
                />
              </label>
            )}
            <button
              type="button"
              className="icon"
              aria-label={`Remove fee ${i + 1}`}
              disabled={rows.length === 1}
              onClick={() => setRows(rows.filter((x) => x.key !== row.key))}
            >
              <Trash2 size={16} />
            </button>
            {products.length > 0 && (
              <PlanGoods
                fee={i + 1}
                goods={row.goods}
                products={products}
                add={() =>
                  change(row.key, {
                    goods: [...row.goods, { key: next.current++, productId: '', quantity: '1' }],
                    // Sales have their own account, so profit on them can be seen.
                    ...(!row.goods.length && accounts.some((x) => x.code === shopSales)
                      ? { account: shopSales }
                      : {}),
                  })
                }
                change={(goods) => change(row.key, { goods })}
              />
            )}
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={rows.length >= 20}
            onClick={() =>
              setRows([
                ...rows,
                { key: next.current++, name: '', account: first, amount: '', gst: 0, goods: [] },
              ])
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
      {taxed && (
        <p className="full finance-copy">
          Amounts include GST. School fees such as tuition are usually exempt, so ask your
          accountant which rate fits each fee.
        </p>
      )}
      <fieldset className="full finance-lines">
        <legend>Terms (instalments)</legend>
        <label>
          Families pay
          <Select
            label="Families pay"
            value={String(parts.length || 1)}
            options={termChoices}
            onChange={(count) => inTerms(Number(count))}
          />
        </label>
        {parts.map((part, i) => (
          <div
            className="finance-line"
            key={part.key}
            role="group"
            aria-label={`Instalment ${i + 1}`}
          >
            <label>
              Name
              <input
                required
                maxLength={60}
                placeholder="Quarter 1"
                value={part.label}
                onChange={(event) => changePart(part.key, { label: event.target.value })}
              />
            </label>
            <DatePicker
              label="Due date"
              name={'due-' + part.key}
              required
              defaultValue={part.due}
              today={today}
              onChange={(due) => changePart(part.key, { due })}
            />
            <label>
              Share (%)
              <input
                inputMode="decimal"
                required
                pattern="\d{1,3}(\.\d{1,2})?"
                data-pattern-message="Enter a share as a number, such as 25 or 33.33."
                placeholder="25"
                value={part.value}
                onChange={(event) => changePart(part.key, { value: event.target.value })}
              />
            </label>
            <button
              type="button"
              className="icon"
              aria-label={`Remove instalment ${i + 1}`}
              onClick={() => setParts(parts.filter((x) => x.key !== part.key))}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={parts.length >= 12}
            onClick={() =>
              setParts([...parts, { key: next.current++, label: '', due: today, value: '' }])
            }
          >
            <Plus size={16} /> Add instalment
          </Button>
        </div>
        {parts.length > 0 && (
          <small aria-live="polite">
            {shares === 10_000
              ? 'Shares add up to 100%.' +
                (total && equalShares(parts.map((part) => toShare(part.value)))
                  ? ` Each term is ${total % parts.length ? 'about ' : ''}${exactMoney(Math.round(total / parts.length))}.`
                  : '')
              : `Shares add up to ${shares / 100}%. They must add up to 100%.`}
          </small>
        )}
      </fieldset>
      <label>
        Late fee (₹, optional)
        <input name="lateFee" {...rupeeInput} placeholder="250" />
        <small>Charged once on each bill left unpaid after the grace period.</small>
      </label>
      <label>
        Grace period (days)
        <input name="lateAfter" type="number" min={0} max={365} defaultValue={0} />
      </label>
      <p className="full finance-copy">
        Charges are fixed once the plan is created. To change them, archive the plan and create
        another.
      </p>
    </ActionDialog>
  )
}

// What each student collects for one fee, such as two shirts and a set of books.
function PlanGoods({
  fee,
  goods,
  products,
  add,
  change,
}: {
  fee: number
  goods: Goods[]
  products: { id: string; name: string }[]
  add: () => void
  change: (goods: Goods[]) => void
}) {
  const edit = (key: number, fields: Partial<Goods>) =>
    change(goods.map((x) => (x.key === key ? { ...x, ...fields } : x)))
  return (
    <div className="plan-goods">
      {goods.map((row, i) => (
        <div
          className="plan-goods-line"
          key={row.key}
          role="group"
          aria-label={`Item ${i + 1} in fee ${fee}`}
        >
          <label>
            Uniform or book
            <Select
              name={'product-' + row.key}
              label="Uniform or book"
              required
              placeholder="Choose one"
              value={row.productId}
              options={products
                .filter((x) => x.id === row.productId || !goods.some((g) => g.productId === x.id))
                .map((x) => ({ value: x.id, label: x.name }))}
              onChange={(productId) => edit(row.key, { productId })}
            />
          </label>
          <label>
            Per student
            <input
              type="number"
              required
              min={1}
              max={100}
              value={row.quantity}
              onChange={(event) => edit(row.key, { quantity: event.target.value })}
            />
          </label>
          <button
            type="button"
            className="icon"
            aria-label={`Remove item ${i + 1} from fee ${fee}`}
            onClick={() => change(goods.filter((x) => x.key !== row.key))}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="text-action"
        aria-label={`Include a uniform or book in fee ${fee}`}
        disabled={goods.length >= Math.min(20, products.length)}
        onClick={add}
      >
        <Plus size={14} aria-hidden /> Include a uniform or book
      </button>
    </div>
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
  const [instalment, setInstalment] = useState(plan.instalments.length ? 'all' : 'whole')
  const goods = plan.items.flatMap((x) => x.goods).map((x) => `${x.quantity} × ${x.name}`)
  const all = instalment === 'all'
  const part = plan.instalments.find((x) => String(x.line) === instalment)
  return (
    <ActionDialog
      title="Issue bills"
      action="Issue bills"
      close={close}
      disabled={!plan.students}
      submit={async (form, requestId) => {
        const body = {
          requestId,
          label: part ? part.label : all ? 'All instalments' : String(form.get('label')),
          posted: String(form.get('posted')),
          due: part ? part.due : String(form.get(all ? 'posted' : 'due')),
          ...(part ? { instalment: part.line } : {}),
          ...(all ? { all: true as const } : {}),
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
          ? `${plan.name} charges ${exactMoney(plan.total)} to ${plan.students === 1 ? 'the 1 student' : `each of the ${plan.students} students`} in ${classTitle(plan.grade)}, ${academicLabel(plan.year)}. Anyone who already has a bill with this name is skipped. Students who have already moved up to the next year are included.`
          : `No students are placed in ${classTitle(plan.grade)}, ${academicLabel(plan.year)} yet. Place them from Students first.`}
      </p>
      {goods.length > 0 && (
        <p className="full finance-copy">
          Each student can then collect {goods.join(', ')} under Uniforms and books
          {plan.instalments.length > 0 && ', once for all the instalments'}. The size is chosen when
          it is handed over.
        </p>
      )}
      {plan.instalments.length > 0 && (
        <label className="full">
          Instalment
          <Select
            label="Instalment"
            value={instalment}
            onChange={setInstalment}
            options={[
              { value: 'all', label: `All ${plan.instalments.length} instalments, one bill each` },
              { value: 'whole', label: 'One bill for the whole plan' },
              ...plan.instalments.map((x) => ({
                value: String(x.line),
                label: `${x.label} · ${x.share / 100}% · due ${pretty(x.due, true)}`,
              })),
            ]}
          />
        </label>
      )}
      {part ? (
        <p className="full finance-copy">
          Bills {part.share / 100}% of each charge as “{part.label}”, due {pretty(part.due, true)}.
        </p>
      ) : all ? (
        <ul className="full finance-copy plan-terms">
          {plan.instalments.map((x) => (
            <li key={x.line}>
              {x.label}: {x.share / 100}%, due {pretty(x.due, true)}
            </li>
          ))}
        </ul>
      ) : (
        <label className="full">
          Term or month
          <input name="label" required maxLength={60} placeholder="Term 1" />
        </label>
      )}
      <DatePicker label="Bill date" name="posted" required today={today} defaultValue={today} />
      {!part && !all && (
        <DatePicker label="Due date" name="due" required today={today} defaultValue={today} />
      )}
    </ActionDialog>
  )
}
