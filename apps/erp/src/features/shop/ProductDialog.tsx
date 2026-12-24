'use client'
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  productKinds,
  type Product,
  type ProductCommand,
  type ProductKind,
} from '@campus/contracts'
import { Button, Checkbox, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import {
  ActionDialog,
  rupeeInput,
  toPaise,
  toRupees,
} from '@campus/workspace/features/forms/shared'
import { GstSelect, useGst } from '../billing/GstSelect'

type Row = {
  id: string
  size: string
  code: string
  price: string
  reorderAt: string
  active: boolean
  saved: boolean
}
const blank = (): Row => ({
  id: crypto.randomUUID(),
  size: '',
  code: '',
  price: '',
  reorderAt: '0',
  active: true,
  saved: false,
})

export function ProductDialog({
  product,
  close,
  done,
}: {
  product?: Product
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const taxed = useGst()
  const [kind, setKind] = useState<ProductKind>(product?.kind ?? 'Uniform')
  const [rows, setRows] = useState<Row[]>(
    () =>
      product?.sizes.map((x) => ({
        ...x,
        price: toRupees(x.price),
        reorderAt: String(x.reorderAt),
        saved: true,
      })) ?? [blank()],
  )
  const change = (id: string, fields: Partial<Row>) =>
    setRows(rows.map((row) => (row.id === id ? { ...row, ...fields } : row)))
  return (
    <ActionDialog
      title={product ? 'Edit ' + product.name : 'New uniform or book'}
      action="Save item"
      size="wide"
      close={close}
      submit={async (form, id) => {
        const body = {
          id: product?.id ?? id,
          name: String(form.get('name')),
          kind,
          active: form.get('status') !== 'Not sold',
          version: product?.version ?? 0,
          gst: taxed ? Number(form.get('gst')) : (product?.gst ?? 0),
          sizes: rows.map((row) => ({
            id: row.id,
            size: row.size,
            code: row.code,
            price: toPaise(row.price),
            reorderAt: Number(row.reorderAt || 0),
            active: row.active,
          })),
        } satisfies ProductCommand
        await request('erp/shop/products', token, body)
        done()
      }}
    >
      <label className="full">
        Name
        <input
          name="name"
          required
          minLength={2}
          maxLength={60}
          placeholder="School shirt"
          defaultValue={product?.name}
        />
      </label>
      <label className={product ? undefined : 'full'}>
        Type
        <Select
          label="Type"
          value={kind}
          options={productKinds}
          onChange={(value) => setKind(value as ProductKind)}
        />
      </label>
      {product && (
        <label>
          Status
          <Select
            name="status"
            label="Status"
            options={['On sale', 'Not sold']}
            defaultValue={product.active ? 'On sale' : 'Not sold'}
          />
        </label>
      )}
      {taxed && (
        <label className="full">
          GST in the price
          <GstSelect name="gst" defaultValue={product?.gst} />
          <small>
            Printed on the bill and set aside as GST payable. Ask your accountant which rate fits.
          </small>
        </label>
      )}
      <div className="full finance-lines">
        {rows.map((row, i) => (
          <div className="size-line" key={row.id} role="group" aria-label={`Size ${i + 1}`}>
            <label>
              Size
              <input
                required={rows.length > 1}
                maxLength={16}
                placeholder={kind === 'Book' ? 'Leave empty' : '28'}
                value={row.size}
                onChange={(event) => change(row.id, { size: event.target.value })}
              />
            </label>
            <label>
              Code
              <input
                required
                maxLength={20}
                pattern="[A-Za-z0-9][A-Za-z0-9\/\-]*"
                data-pattern-message="Use letters, numbers, / and -, such as SHIRT-28."
                placeholder={kind === 'Book' ? 'BK-MATHS-5' : 'SHIRT-28'}
                value={row.code}
                onChange={(event) => change(row.id, { code: event.target.value })}
              />
            </label>
            <label>
              Price (₹)
              <input
                {...rupeeInput}
                required
                value={row.price}
                onChange={(event) => change(row.id, { price: event.target.value })}
              />
            </label>
            <label>
              Warn at
              <input
                type="number"
                min={0}
                max={1_000_000}
                value={row.reorderAt}
                onChange={(event) => change(row.id, { reorderAt: event.target.value })}
              />
            </label>
            {row.saved ? (
              <label className="check">
                <Checkbox
                  checked={row.active}
                  onCheckedChange={(active) => change(row.id, { active: !!active })}
                />
                <span>On sale</span>
              </label>
            ) : (
              <button
                type="button"
                className="icon"
                aria-label={`Remove size ${i + 1}`}
                disabled={rows.length === 1}
                onClick={() => setRows(rows.filter((x) => x.id !== row.id))}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={rows.length >= 40}
            onClick={() => {
              const last = rows[rows.length - 1]
              setRows([...rows, { ...blank(), price: last.price, reorderAt: last.reorderAt }])
            }}
          >
            <Plus size={16} /> Add size
          </Button>
        </div>
      </div>
      <p className="full finance-copy">
        {taxed ? 'Prices include GST. ' : 'Enter the full price a family pays. '}Leave the size
        empty for something with one size, such as a book. “Warn at” shows the item as low at or
        below that number, and 0 turns it off. A new price applies to new sales only.
      </p>
    </ActionDialog>
  )
}
