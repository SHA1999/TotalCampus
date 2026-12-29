'use client'
import type {
  Stock,
  StockCountCommand,
  StockIssueCommand,
  StockItem,
  StockItemCommand,
} from '@campus/contracts'
import { DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { CostBranchField, costBranchOf } from '@campus/workspace/features/branches/Branches'
import { ActionDialog, rupeeInput, toPaise } from '@campus/workspace/features/forms/shared'

const supplies = '5010'

export function ItemDialog({
  item,
  close,
  done,
}: {
  item?: StockItem
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={item ? 'Edit stock item' : 'New stock item'}
      action="Save item"
      close={close}
      submit={async (form, id) => {
        const text = (name: string) => String(form.get(name) ?? '')
        const body = {
          id: item?.id ?? id,
          code: text('code'),
          name: text('name'),
          unit: text('unit'),
          reorderAt: Number(text('reorderAt') || 0),
          active: text('status') !== 'Inactive',
          version: item?.version ?? 0,
        } satisfies StockItemCommand
        await request('erp/stock', token, body)
        done()
      }}
    >
      <label>
        Name
        <input
          name="name"
          required
          minLength={2}
          maxLength={80}
          placeholder="A4 paper"
          defaultValue={item?.name}
        />
      </label>
      <label>
        Code
        <input
          name="code"
          required
          maxLength={20}
          pattern="[A-Za-z0-9][A-Za-z0-9\/\-]*"
          data-pattern-message="Use letters, numbers, / and -, such as PAP-A4."
          defaultValue={item?.code}
        />
      </label>
      <label>
        Counted in
        <input name="unit" required maxLength={20} placeholder="reams" defaultValue={item?.unit} />
      </label>
      <label>
        Warn when stock is at or below
        <input
          name="reorderAt"
          type="number"
          min={0}
          max={1_000_000}
          defaultValue={item?.reorderAt ?? 0}
        />
        <small>Use 0 for no warning.</small>
      </label>
      {item && (
        <label>
          Status
          <Select
            name="status"
            label="Status"
            options={['Active', 'Inactive']}
            defaultValue={item.active ? 'Active' : 'Inactive'}
          />
        </label>
      )}
    </ActionDialog>
  )
}

export function IssueDialog({
  item,
  stock,
  close,
  done,
}: {
  item: StockItem
  stock: Stock
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={'Issue ' + item.name}
      action="Issue stock"
      close={close}
      submit={async (form, id) => {
        const body = {
          id,
          posted: String(form.get('posted')),
          quantity: Number(form.get('quantity')),
          to: String(form.get('to')),
          account: String(form.get('account')),
          branchId: costBranchOf(form.get('branch')),
        } satisfies StockIssueCommand
        await request(`erp/stock/${item.id}/issue`, token, body)
        done()
      }}
    >
      <label>
        Quantity
        <input name="quantity" type="number" required min={1} max={item.quantity} />
        <small>
          {item.quantity} {item.unit} in stock
        </small>
      </label>
      <DatePicker
        label="Date"
        name="posted"
        required
        today={stock.today}
        defaultValue={stock.today}
      />
      <label>
        Issued to
        <input name="to" required minLength={2} maxLength={80} placeholder="Class 5" />
      </label>
      <label>
        Expense account
        <Select
          name="account"
          label="Expense account"
          required
          placeholder="Choose an account"
          defaultValue={stock.accounts.some((a) => a.code === supplies) ? supplies : undefined}
          options={stock.accounts.map((a) => ({ value: a.code, label: a.name }))}
        />
      </label>
      <CostBranchField className="full">The one that pays for it.</CostBranchField>
    </ActionDialog>
  )
}

export function CountDialog({
  item,
  today,
  close,
  done,
}: {
  item: StockItem
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={'Count ' + item.name}
      action="Save count"
      close={close}
      submit={async (form, id) => {
        const body = {
          id,
          posted: String(form.get('posted')),
          expected: item.quantity,
          counted: Number(form.get('counted')),
          rate: item.quantity ? null : toPaise(form.get('rate')),
          note: String(form.get('note')),
          branchId: costBranchOf(form.get('branch')),
        } satisfies StockCountCommand
        await request(`erp/stock/${item.id}/count`, token, body)
        done()
      }}
    >
      <p className="full finance-copy">
        {item.quantity
          ? `The record says ${item.quantity} ${item.unit}. Any difference is posted to Stock adjustments at the average cost.`
          : 'For the first count of an item, this sets its opening stock. Do not count goods you will enter on a supplier bill.'}
      </p>
      <label>
        Quantity counted
        <input name="counted" type="number" required min={0} max={1_000_000} />
        <small>In {item.unit}</small>
      </label>
      <DatePicker label="Date" name="posted" required today={today} defaultValue={today} />
      {!item.quantity && (
        <label>
          Cost of one (₹)
          <input {...rupeeInput} name="rate" required />
        </label>
      )}
      <label className={item.quantity ? 'full' : undefined}>
        Note
        <input name="note" required minLength={3} maxLength={200} placeholder="Shelf count" />
      </label>
      <CostBranchField className="full">Any difference is booked there.</CostBranchField>
    </ActionDialog>
  )
}
