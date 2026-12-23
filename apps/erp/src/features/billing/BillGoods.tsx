'use client'
import { useState } from 'react'
import {
  sizedName,
  type BillDetail,
  type BillGoods,
  type HandOverCommand,
  type TakeBackCommand,
} from '@campus/contracts'
import { DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import '../shop/shop.css'

export type Returned = { goods: BillGoods; size: BillGoods['sizes'][number] }

// The uniforms and books on a bill, with the sizes the student has.
export function BillGoodsList({
  bill,
  canPost,
  handOver,
  takeBack,
}: {
  bill: BillDetail
  canPost: boolean
  handOver: () => void
  takeBack: (returned: Returned) => void
}) {
  const open = canPost && bill.status !== 'Cancelled'
  return (
    <section aria-label="Uniforms and books">
      <div className="goods-heading">
        <h3>Uniforms and books</h3>
        {open && bill.goods.some((x) => x.handed < x.quantity) && (
          <button className="text-action" onClick={handOver}>
            Hand over
          </button>
        )}
      </div>
      <div className="finance-rows">
        {bill.goods.flatMap((goods) => {
          const chosen = goods.sizes.find((x) => x.id === goods.itemId)
          const left = goods.quantity - goods.handed
          return [
            ...goods.sizes
              .filter((size) => size.out > 0)
              .map((size) => {
                const name = sizedName(goods.name, size.size)
                return (
                  <div key={goods.id + size.id}>
                    <span>
                      {size.out} × {name}
                      <small>Handed over</small>
                    </span>
                    {open && (
                      <button
                        className="text-action"
                        aria-label={'Take back ' + name}
                        onClick={() => takeBack({ goods, size })}
                      >
                        Take back
                      </button>
                    )}
                  </div>
                )
              }),
            ...(left > 0
              ? [
                  <div key={goods.id}>
                    <span>
                      {left} × {sizedName(goods.name, chosen?.size ?? '')}
                      <small>
                        {bill.status === 'Cancelled' ? 'Not handed over' : 'To hand over'}
                      </small>
                    </span>
                  </div>,
                ]
              : []),
          ]
        })}
      </div>
    </section>
  )
}

export function HandOverDialog({
  bill,
  close,
  done,
}: {
  bill: BillDetail
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const waiting = bill.goods.filter((x) => x.handed < x.quantity)
  const [rows, setRows] = useState(() =>
    waiting.map((goods) => {
      const left = goods.quantity - goods.handed
      const sizes = goods.sizes.filter((x) => x.active)
      const sold = sizes.find((x) => x.id === goods.itemId)
      const size = sold ?? (sizes.length === 1 ? sizes[0] : undefined)
      return {
        goods,
        left,
        sizes,
        itemId: size?.id ?? '',
        // Nothing is suggested for a size that has run out.
        quantity: String(size ? Math.min(left, size.quantity) : left),
      }
    }),
  )
  const change = (id: string, fields: { itemId?: string; quantity?: string }) =>
    setRows(rows.map((row) => (row.goods.id === id ? { ...row, ...fields } : row)))
  const giving = rows.filter((row) => Number(row.quantity) > 0)
  return (
    <ActionDialog
      title="Hand over"
      action="Hand over"
      size="wide"
      close={close}
      disabled={!giving.length}
      submit={async (form, requestId) => {
        const body = {
          requestId,
          posted: String(form.get('posted')),
          lines: giving.map((row) => ({
            goodsId: row.goods.id,
            itemId: row.itemId,
            quantity: Number(row.quantity),
          })),
        } satisfies HandOverCommand
        await request(`erp/bills/${bill.id}/hand-over`, token, body)
        done()
      }}
    >
      <p className="full finance-copy">
        {bill.student} has {bill.status === 'Paid' ? 'paid' : 'not finished paying'} {bill.voucher}.
        Handing over takes the items out of stock. Use 0 for anything the student is not taking now.
      </p>
      <div className="full finance-lines">
        {rows.map((row) => (
          <div className="goods-line" key={row.goods.id} role="group" aria-label={row.goods.name}>
            <p>
              <strong>{row.goods.name}</strong>
              <small>{row.left} to hand over</small>
            </p>
            {row.goods.sizes.length > 1 || row.goods.sizes[0].size ? (
              <label>
                Size
                <Select
                  name={'size-' + row.goods.id}
                  label="Size"
                  required={Number(row.quantity) > 0}
                  placeholder="Choose a size"
                  value={row.itemId}
                  options={row.sizes.map((x) => ({
                    value: x.id,
                    label: `${x.size || 'One size'} (${x.quantity} in stock)`,
                  }))}
                  onChange={(itemId) => change(row.goods.id, { itemId })}
                />
              </label>
            ) : (
              <p>
                <small>{row.sizes[0]?.quantity ?? 0} in stock</small>
              </p>
            )}
            <label>
              Quantity
              <input
                type="number"
                required
                min={0}
                max={row.left}
                value={row.quantity}
                onChange={(event) => change(row.goods.id, { quantity: event.target.value })}
              />
            </label>
          </div>
        ))}
      </div>
      <DatePicker
        label="Date"
        name="posted"
        required
        today={bill.today}
        defaultValue={bill.today}
      />
    </ActionDialog>
  )
}

export function TakeBackDialog({
  bill,
  returned: { goods, size },
  close,
  done,
}: {
  bill: BillDetail
  returned: Returned
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={'Take back ' + sizedName(goods.name, size.size)}
      action="Take back"
      close={close}
      submit={async (form, requestId) => {
        const body = {
          requestId,
          goodsId: goods.id,
          itemId: size.id,
          quantity: Number(form.get('quantity')),
          reason: String(form.get('reason')),
        } satisfies TakeBackCommand
        await request(`erp/bills/${bill.id}/take-back`, token, body)
        done()
      }}
    >
      <p className="full finance-copy">
        This puts the item back in stock and does not change the bill. You can then hand over
        another size, or cancel the bill if the student is not keeping anything.
      </p>
      <label>
        Quantity
        <input
          name="quantity"
          type="number"
          required
          min={1}
          max={size.out}
          defaultValue={size.out}
        />
      </label>
      <label>
        Reason
        <input name="reason" required minLength={3} maxLength={200} placeholder="Too small" />
      </label>
    </ActionDialog>
  )
}
