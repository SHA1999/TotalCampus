'use client'
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  classTitle,
  paymentMethods,
  sizedName,
  type SaleCommand,
  type Shop,
  type StudentOption,
} from '@campus/contracts'
import { Button, Checkbox, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { SearchSelect } from '@campus/workspace/features/forms/SearchSelect'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { exactMoney } from '@campus/workspace/lib/format'

const later = 'Later, with their fees'
type Row = { key: number; itemId: string; quantity: string }

export function SellDialog({
  shop,
  close,
  done,
}: {
  shop: Shop
  close: () => void
  done: (id: string) => void
}) {
  const { token } = useWorkspace()
  const [next, setNext] = useState(1)
  const [rows, setRows] = useState<Row[]>([{ key: 0, itemId: '', quantity: '1' }])
  const [paying, setPaying] = useState<string>(later)
  const [handOver, setHandOver] = useState(true)
  const items = shop.products
    .filter((p) => p.active)
    .flatMap((p) =>
      p.sizes.filter((x) => x.active).map((x) => ({ ...x, name: sizedName(p.name, x.size) })),
    )
  const price = (row: Row) => items.find((x) => x.id === row.itemId)?.price ?? 0
  const change = (key: number, fields: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...fields } : row)))
  const total = rows.reduce((sum, row) => sum + price(row) * (Number(row.quantity) || 0), 0)
  return (
    <ActionDialog
      title="Sell to a student"
      action={paying === later ? 'Add to fees' : `Record ${exactMoney(total)} received`}
      size="wide"
      close={close}
      submit={async (form, requestId) => {
        const text = (name: string) => String(form.get(name) ?? '')
        const method = paymentMethods.find((x) => x === paying)
        const body = {
          requestId,
          studentId: text('student'),
          posted: text('posted'),
          due: method ? text('posted') : text('due'),
          lines: rows.map((row) => ({
            itemId: row.itemId,
            quantity: Number(row.quantity),
            price: price(row),
          })),
          handOver,
          payment: method ? { method, reference: text('reference') } : null,
        } satisfies SaleCommand
        const { id } = await request<{ id: string }>('erp/shop/sales', token, body)
        done(id)
      }}
    >
      <SearchSelect<StudentOption>
        path="erp/shop/students"
        name="student"
        label="Student"
        find="Find a student"
        empty="No students are enrolled yet."
        choice={(s) => ({
          value: s.id,
          label: `${s.name}, ${classTitle(s.grade)} (${s.admissionNo})`,
        })}
      />
      <div className="full finance-lines">
        {rows.map((row, i) => (
          <div className="sale-line" key={row.key} role="group" aria-label={`Item ${i + 1}`}>
            <label>
              Item
              <Select
                name={'item-' + row.key}
                label="Item"
                required
                placeholder="Choose an item"
                value={row.itemId}
                options={items
                  .filter((x) => x.id === row.itemId || !rows.some((r) => r.itemId === x.id))
                  .map((x) => ({
                    value: x.id,
                    label: `${x.name}, ${exactMoney(x.price)} (${x.quantity} in stock)`,
                  }))}
                onChange={(itemId) => change(row.key, { itemId })}
              />
            </label>
            <label>
              Quantity
              <input
                type="number"
                required
                min={1}
                max={100}
                value={row.quantity}
                onChange={(event) => change(row.key, { quantity: event.target.value })}
              />
            </label>
            <output aria-label="Amount">
              {exactMoney(price(row) * (Number(row.quantity) || 0))}
            </output>
            <button
              type="button"
              className="icon"
              aria-label={`Remove item ${i + 1}`}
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
            disabled={rows.length >= Math.min(20, items.length)}
            onClick={() => {
              setRows([...rows, { key: next, itemId: '', quantity: '1' }])
              setNext(next + 1)
            }}
          >
            <Plus size={16} /> Add item
          </Button>
        </div>
      </div>
      <div className="full finance-total">
        <span>Total, with GST</span>
        <strong>{exactMoney(total)}</strong>
      </div>
      <label>
        Payment
        <Select
          label="Payment"
          value={paying}
          options={[later, ...paymentMethods]}
          onChange={setPaying}
        />
      </label>
      {paying === later ? (
        <DatePicker
          label="Due date"
          name="due"
          required
          today={shop.today}
          defaultValue={shop.today}
        />
      ) : (
        <label>
          Reference
          <input name="reference" maxLength={80} placeholder="UPI or cheque number" />
        </label>
      )}
      <DatePicker
        label="Sale date"
        name="posted"
        required
        today={shop.today}
        defaultValue={shop.today}
      />
      <label className="check full">
        <Checkbox checked={handOver} onCheckedChange={(on) => setHandOver(!!on)} />
        <span>Hand the items over now</span>
      </label>
    </ActionDialog>
  )
}
