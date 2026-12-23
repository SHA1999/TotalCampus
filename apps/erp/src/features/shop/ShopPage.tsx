'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Plus, ShoppingBag } from 'lucide-react'
import { type Product, type Shop } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney } from '@campus/workspace/lib/format'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { GoodsBills } from './GoodsBills'
import './shop.css'

const loading = () => <LoadingOverlay />
const ProductDialog = dynamic(() => import('./ProductDialog').then((m) => m.ProductDialog), {
  loading,
})
const SellDialog = dynamic(() => import('./SellDialog').then((m) => m.SellDialog), { loading })
const BillDialog = dynamic(() => import('../billing/BillDialog').then((m) => m.BillDialog), {
  loading,
})
const views = ['To hand over', 'All sales', 'Items'] as const

export function ShopPage() {
  const canPost = useWorkspace().data.permissions.payment
  const { data, error, reload } = useReport<Shop>('erp/shop')
  const [chosen, setView] = useState<string>()
  const [editing, setEditing] = useState<Product | 'new'>()
  const [selling, setSelling] = useState(false)
  const [billId, setBillId] = useState<string>()
  // Reloads the list of bills after a change.
  const [changes, setChanges] = useState(0)
  const { setNotice, toast } = useNotice()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="uniforms and books" />
    )
  const view = chosen ?? (data.products.length ? views[0] : 'Items')
  const done = (message: string) => {
    setEditing(undefined)
    setSelling(false)
    setNotice(message)
    setChanges((n) => n + 1)
    void reload()
  }
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Uniforms and books</h1>
          <p>
            {data.waiting
              ? `${data.waiting} ${data.waiting === 1 ? 'bill has' : 'bills have'} items to hand over`
              : 'Sell to a student, or include items in a fee plan. Either way they join the student’s fees.'}
          </p>
        </div>
        {canPost && (
          <div className="finance-actions">
            <Button variant="secondary" onClick={() => setEditing('new')}>
              <Plus size={17} /> New item
            </Button>
            <Button
              disabled={!data.products.some((x) => x.active)}
              onClick={() => setSelling(true)}
            >
              <ShoppingBag size={17} /> Sell to a student
            </Button>
          </div>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      <Tabs values={views} value={view} select={setView} />
      {view === 'Items' ? (
        <section className="panel" aria-label="Items for sale">
          {data.products.length ? (
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Type</th>
                    <th>Sizes, prices and stock</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {data.products.map((product) => (
                    <tr key={product.id}>
                      <td>
                        <span>
                          <strong>{product.name}</strong>
                          {!product.active && <small>Not sold</small>}
                        </span>
                      </td>
                      <td data-label="Type">{product.kind}</td>
                      <td className="wrap">
                        <div className="shop-sizes">
                          {product.sizes
                            .filter((x) => x.active)
                            .map((x) => (
                              <span key={x.id}>
                                {x.size && <strong>{x.size} · </strong>}
                                {exactMoney(x.price)}
                                <small>
                                  {x.quantity} in stock{x.low && ', low'}
                                </small>
                              </span>
                            ))}
                        </div>
                      </td>
                      <td>
                        {canPost && (
                          <button
                            className="text-action"
                            aria-label={'Edit ' + product.name}
                            onClick={() => setEditing(product)}
                          >
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="finance-empty">
              Nothing for sale yet.{canPost && ' Add a uniform or book with its sizes and prices.'}
            </p>
          )}
          {data.products.length > 0 && (
            <p className="finance-empty">
              Every size is also an item in Stock. Enter a supplier bill in Purchasing when more
              arrive, or count what is on the shelf in Stock.
            </p>
          )}
        </section>
      ) : (
        <GoodsBills
          key={view}
          view={view === 'All sales' ? 'All' : 'Waiting'}
          changes={changes}
          open={setBillId}
        />
      )}
      {editing && (
        <ProductDialog
          product={editing === 'new' ? undefined : editing}
          close={() => setEditing(undefined)}
          done={() => {
            setView('Items')
            done('Item saved')
          }}
        />
      )}
      {selling && (
        <SellDialog
          shop={data}
          close={() => setSelling(false)}
          done={(id) => {
            done('Sale saved')
            setView('All sales')
            setBillId(id)
          }}
        />
      )}
      {billId && <BillDialog id={billId} close={() => setBillId(undefined)} changed={done} />}
      {toast}
    </div>
  )
}
