'use client'
import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  purchaseKinds,
  type OrderCommand,
  type PurchaseKind,
  type PurchaseLine,
  type PurchaseOrder,
  type Purchasing,
  type SupplierBillCommand,
} from '@campus/contracts'
import { Button, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import {
  CostBranchField,
  costBranchOf,
  useBranches,
} from '@campus/workspace/features/branches/Branches'
import {
  ActionDialog,
  rupeeInput,
  toPaise,
  toRupees,
} from '@campus/workspace/features/forms/shared'
import { exactMoney } from '@campus/workspace/lib/format'
import './purchasing.css'

type Row = {
  key: number
  // Set when the line comes from an order, which fixes what was bought.
  orderLine?: number
  left?: number
  kind: PurchaseKind
  itemId: string
  name: string
  account: string
  quantity: string
  price: string
}
const wholeNumber = {
  type: 'number',
  inputMode: 'numeric',
  min: 1,
  max: 1_000_000,
  required: true,
} as const

// Places an order, or enters a supplier's bill with or without one.
export function PurchaseDialog({
  order,
  placing,
  data,
  close,
  done,
}: {
  order?: PurchaseOrder
  placing: boolean
  data: Purchasing
  close: () => void
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  const { several, costName } = useBranches()
  const next = useRef(100)
  const blank = (): Row => ({
    key: next.current++,
    kind: data.items.length ? 'Stock' : 'Expense',
    itemId: '',
    name: '',
    account: '',
    quantity: '1',
    price: '',
  })
  const [rows, setRows] = useState<Row[]>(() =>
    order
      ? order.lines
          .filter((line) => line.received < line.quantity)
          .map((line) => ({
            ...blank(),
            orderLine: line.line,
            left: line.quantity - line.received,
            kind: line.kind,
            name: line.name,
            quantity: String(line.quantity - line.received),
            price: toRupees(line.rate),
          }))
      : [blank()],
  )
  const suppliers = data.suppliers.filter((s) => s.active || s.id === order?.supplierId)
  const change = (key: number, fields: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...fields } : row)))
  const total = rows.reduce(
    (sum, row) => sum + (Number(row.quantity) || 0) * (toPaise(row.price) || 0),
    0,
  )
  const newLine = (row: Row): PurchaseLine => {
    const common = { quantity: Number(row.quantity), rate: toPaise(row.price) }
    if (row.kind === 'Stock') return { ...common, kind: row.kind, itemId: row.itemId }
    if (row.kind === 'Asset') return { ...common, kind: row.kind, name: row.name }
    return { ...common, kind: row.kind, name: row.name, account: row.account }
  }
  return (
    <ActionDialog
      title={placing ? 'New order' : order ? 'Bill for ' + order.voucher : 'New supplier bill'}
      action={placing ? 'Place order' : 'Save bill'}
      size="wide"
      close={close}
      submit={async (form, id) => {
        const text = (name: string) => String(form.get(name) ?? '')
        const supplierId = order?.supplierId ?? text('supplier')
        if (placing) {
          const body = {
            id,
            supplierId,
            ordered: text('posted'),
            expected: text('due') || null,
            branchId: costBranchOf(form.get('branch')),
            lines: rows.map(newLine),
          } satisfies OrderCommand
          await request('erp/orders', token, body)
          return done('Order placed')
        }
        const body = {
          id,
          supplierId,
          orderId: order?.id ?? null,
          billNo: text('billNo'),
          posted: text('posted'),
          due: text('due'),
          branchId: costBranchOf(form.get('branch')),
          lines: rows.map((row) =>
            row.orderLine
              ? {
                  orderLine: row.orderLine,
                  quantity: Number(row.quantity),
                  rate: toPaise(row.price),
                }
              : newLine(row),
          ),
        } satisfies SupplierBillCommand
        await request('erp/supplier-bills', token, body)
        done('Supplier bill saved')
      }}
    >
      <label className={placing ? 'full' : undefined}>
        Supplier
        {order ? (
          <input value={order.supplier} readOnly />
        ) : (
          <Select
            name="supplier"
            label="Supplier"
            required
            placeholder="Choose a supplier"
            defaultValue={suppliers.length === 1 ? suppliers[0].id : undefined}
            options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
          />
        )}
      </label>
      {!placing && (
        <label>
          Supplier’s bill number
          <input name="billNo" required maxLength={40} autoComplete="off" />
        </label>
      )}
      <DatePicker
        label={placing ? 'Order date' : 'Bill date'}
        name="posted"
        required
        today={data.today}
        defaultValue={data.today}
      />
      <DatePicker
        label={placing ? 'Expected by (optional)' : 'Pay by'}
        name="due"
        required={!placing}
        today={data.today}
        defaultValue={placing ? undefined : data.today}
      />
      {order?.branch ? (
        several && (
          <label className="full">
            Branch
            <input value={costName(order.branch)} readOnly />
          </label>
        )
      ) : (
        <CostBranchField className="full" current={order?.branch} />
      )}
      <div className="full finance-lines">
        {rows.map((row, i) => (
          <div className="purchase-line" key={row.key} role="group" aria-label={`Line ${i + 1}`}>
            {row.orderLine ? (
              <p className="purchase-name">
                <strong>{row.name}</strong>
                <small>{row.left} left to receive</small>
              </p>
            ) : (
              <>
                <label>
                  Type
                  <Select
                    label="Type"
                    value={row.kind}
                    options={purchaseKinds}
                    onChange={(kind) => change(row.key, { kind: kind as PurchaseKind })}
                  />
                </label>
                {row.kind === 'Stock' ? (
                  <label className="purchase-what">
                    Stock item
                    <Select
                      name={'item-' + row.key}
                      label="Stock item"
                      required
                      placeholder={
                        data.items.length ? 'Choose an item' : 'Add items in Stock first'
                      }
                      value={row.itemId}
                      options={data.items.map((item) => ({
                        value: item.id,
                        label: `${item.name} (${item.unit})`,
                      }))}
                      onChange={(itemId) => change(row.key, { itemId })}
                    />
                  </label>
                ) : (
                  <label className="purchase-what">
                    What is it?
                    <input
                      required
                      minLength={2}
                      maxLength={80}
                      placeholder={row.kind === 'Asset' ? 'Projector' : 'Fan repair'}
                      value={row.name}
                      onChange={(event) => change(row.key, { name: event.target.value })}
                    />
                  </label>
                )}
              </>
            )}
            <button
              type="button"
              className="icon"
              aria-label={`Remove line ${i + 1}`}
              disabled={rows.length === 1}
              onClick={() => setRows(rows.filter((x) => x.key !== row.key))}
            >
              <Trash2 size={16} />
            </button>
            <label>
              Quantity
              <input
                {...wholeNumber}
                max={row.left ?? wholeNumber.max}
                value={row.quantity}
                onChange={(event) => change(row.key, { quantity: event.target.value })}
              />
            </label>
            <label>
              Price each (₹)
              <input
                {...rupeeInput}
                required
                value={row.price}
                onChange={(event) => change(row.key, { price: event.target.value })}
              />
            </label>
            {!row.orderLine && row.kind === 'Expense' && (
              <label className="purchase-account">
                Account
                <Select
                  name={'account-' + row.key}
                  label="Account"
                  required
                  placeholder="Choose"
                  value={row.account}
                  options={data.accounts.map((a) => ({ value: a.code, label: a.name }))}
                  onChange={(account) => change(row.key, { account })}
                />
              </label>
            )}
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={rows.length >= 20}
            onClick={() => setRows([...rows, blank()])}
          >
            <Plus size={16} /> Add line
          </Button>
        </div>
      </div>
      <div className="full finance-total">
        <span>Total, with GST</span>
        <strong>{exactMoney(total)}</strong>
      </div>
      <p className="full finance-copy">
        {placing
          ? 'An order does not change the accounts. Enter the bill when the goods arrive.'
          : 'Saving adds stock items to Stock and assets to the asset register. Enter only what has arrived.'}
      </p>
    </ActionDialog>
  )
}
