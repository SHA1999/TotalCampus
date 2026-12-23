'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { Stock, StockItem } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney } from '@campus/workspace/lib/format'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'

const loading = () => <LoadingOverlay />
const ItemDialog = dynamic(() => import('./StockDialogs').then((m) => m.ItemDialog), { loading })
const IssueDialog = dynamic(() => import('./StockDialogs').then((m) => m.IssueDialog), { loading })
const CountDialog = dynamic(() => import('./StockDialogs').then((m) => m.CountDialog), { loading })
const HistoryDialog = dynamic(() => import('./HistoryDialog').then((m) => m.HistoryDialog), {
  loading,
})

type Action = 'Issue' | 'Count' | 'History' | 'Edit'

export function StockPage() {
  const canPost = useWorkspace().data.permissions.payment
  const { data, error, reload } = useReport<Stock>('erp/stock')
  const [view, setView] = useState('In use')
  const [adding, setAdding] = useState(false)
  const [acting, setActing] = useState<{ item: StockItem; action: Action }>()
  const { setNotice, toast } = useNotice()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="stock" />
    )
  const low = data.items.filter((item) => item.low)
  const shown =
    view === 'Low' ? low : data.items.filter((item) => item.active === (view === 'In use'))
  const value = data.items.reduce((sum, item) => sum + item.value, 0)
  const close = () => {
    setAdding(false)
    setActing(undefined)
  }
  const done = (message: string) => {
    close()
    setNotice(message)
    void reload()
  }
  const button = (item: StockItem, action: Action) => (
    <button
      className="text-action"
      aria-label={`${action} ${item.name}`}
      onClick={() => setActing({ item, action })}
    >
      {action}
    </button>
  )
  const item = acting?.item
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Stock</h1>
          <p>
            {exactMoney(value)} in stock
            {low.length > 0 && ` · ${low.length} ${low.length === 1 ? 'item is' : 'items are'} low`}
          </p>
        </div>
        {canPost && (
          <Button onClick={() => setAdding(true)}>
            <Plus size={17} /> New item
          </Button>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label="Stock items">
        <div className="toolbar">
          <Tabs values={['In use', 'Low', 'Inactive']} value={view} select={setView} />
        </div>
        {shown.length ? (
          <div className="table-wrap finance-table">
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="amount">In stock</th>
                  <th className="amount">Average cost</th>
                  <th className="amount">Value</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.name}</strong>
                      <small>
                        {row.code}
                        {row.sold && ' · Sold to students'}
                      </small>
                    </td>
                    <td className="amount" data-label="In stock">
                      <span>
                        {row.quantity} {row.unit}
                        {row.low && <small>Low, reorder at {row.reorderAt}</small>}
                      </span>
                    </td>
                    <td className="amount" data-label="Average cost">
                      {row.quantity ? exactMoney(Math.round(row.value / row.quantity)) : '–'}
                    </td>
                    <td className="amount" data-label="Value">
                      {exactMoney(row.value)}
                    </td>
                    <td>
                      {canPost && row.quantity > 0 && button(row, 'Issue')}
                      {canPost && row.active && button(row, 'Count')}
                      {button(row, 'History')}
                      {canPost && !row.sold && button(row, 'Edit')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="finance-empty">
            {view === 'Low'
              ? 'Nothing is low.'
              : view === 'Inactive'
                ? 'No inactive items.'
                : 'No stock items yet. Add one, then count what you have or enter a supplier bill.'}
          </p>
        )}
      </section>
      {(adding || acting?.action === 'Edit') && (
        <ItemDialog item={item} close={close} done={() => done('Stock item saved')} />
      )}
      {item && acting.action === 'Issue' && (
        <IssueDialog item={item} stock={data} close={close} done={() => done('Stock issued')} />
      )}
      {item && acting.action === 'Count' && (
        <CountDialog
          item={item}
          today={data.today}
          close={close}
          done={() => done('Count saved')}
        />
      )}
      {item && acting.action === 'History' && (
        <HistoryDialog
          item={item}
          canPost={canPost}
          close={close}
          changed={() => {
            setNotice('Stock entry undone')
            void reload()
          }}
        />
      )}
      {toast}
    </div>
  )
}
