'use client'
import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { CircleAlert, HandCoins, Plus, Search, Truck, X } from 'lucide-react'
import { billStatuses, type PurchaseOrder, type Purchasing, type Supplier } from '@campus/contracts'
import { Button, Pagination, Select, Tabs, useConfirmation, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { useWork } from '@campus/workspace/lib/useWork'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { StatusBadge } from '../billing/StatusBadge'
import './purchasing.css'

const loading = () => <LoadingOverlay />
const PurchaseDialog = dynamic(() => import('./PurchaseDialog').then((m) => m.PurchaseDialog), {
  loading,
})
const SupplierDialog = dynamic(() => import('./SupplierDialog').then((m) => m.SupplierDialog), {
  loading,
})
const PreviousBillDialog = dynamic(
  () => import('./PreviousBillDialog').then((m) => m.PreviousBillDialog),
  { loading },
)
const SupplierBillDialog = dynamic(
  () => import('./SupplierBillDialog').then((m) => m.SupplierBillDialog),
  { loading },
)
const views = ['Bills', 'Orders', 'Suppliers'] as const

export function PurchasingPage() {
  const { data: workspace, token } = useWorkspace()
  const canPost = workspace.permissions.payment
  const [view, setView] = useState<string>('Bills')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('Open')
  const [page, setPage] = useState(0)
  const [buying, setBuying] = useState<'order' | 'bill' | PurchaseOrder>()
  const [supplier, setSupplier] = useState<Supplier | 'new'>()
  const [billId, setBillId] = useState<string>()
  const [previous, setPrevious] = useState(false)
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  const { working, run } = useWork()
  const { ask, confirmation } = useConfirmation()
  const query = new URLSearchParams({ q: search, status, page: String(page) })
  const { data, error, reload } = useReport<Purchasing>('erp/purchasing?' + query)

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(q.trim())
      setPage(0)
    }, 250)
    return () => clearTimeout(timer)
  }, [q])

  async function changed(message: string) {
    setNotice(message)
    await reload()
  }
  async function closeOrder(order: PurchaseOrder) {
    const started = order.state === 'Part received'
    const sure = await ask({
      title: `${started ? 'Close' : 'Cancel'} order ${order.voucher}?`,
      description: started
        ? 'The rest of this order can no longer be received. What has arrived stays.'
        : 'Nothing has arrived on this order, so it is cancelled.',
      action: started ? 'Close order' : 'Cancel order',
      destructive: true,
    })
    if (!sure) return
    await run(order.id, async () => {
      setProblem('')
      try {
        await request(`erp/orders/${order.id}/close`, token, {})
        await changed(started ? 'Order closed' : 'Order cancelled')
      } catch (err) {
        setProblem((err as Error).message)
      }
    })
  }

  const metrics = [
    {
      Icon: HandCoins,
      label: 'Owed to suppliers',
      value: exactMoney(data?.summary.outstanding ?? 0),
    },
    { Icon: CircleAlert, label: 'Overdue', value: exactMoney(data?.summary.overdue ?? 0) },
    { Icon: Truck, label: 'Orders to receive', value: data?.summary.orders ?? 0 },
  ]
  const ready = !!data?.suppliers.some((s) => s.active)
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Purchasing</h1>
          <p>Order from suppliers, enter their bills when goods arrive, and record payments.</p>
        </div>
        {canPost && data && (
          <div className="finance-actions">
            {!ready ? (
              <Button onClick={() => setSupplier('new')}>
                <Plus size={17} /> New supplier
              </Button>
            ) : (
              <>
                <Button variant="secondary" onClick={() => setBuying('order')}>
                  <Plus size={17} /> New order
                </Button>
                <Button onClick={() => setBuying('bill')}>
                  <Plus size={17} /> New bill
                </Button>
              </>
            )}
          </div>
        )}
      </header>
      {(problem || error) && (
        <div role="alert">
          {problem || error} {error && <button onClick={() => void reload()}>Try again</button>}
        </div>
      )}
      {!data ? (
        !error && <LoadingPanel label="purchasing" />
      ) : (
        <>
          <div className="metrics purchase-metrics">
            {metrics.map(({ Icon, label, value }, i) => (
              <div className={'metric m' + i} key={label}>
                <div>
                  <span className="metric-icon">
                    <Icon size={16} />
                  </span>
                  {label}
                </div>
                <div>
                  <b>{value}</b>
                </div>
              </div>
            ))}
          </div>
          <section className="panel" aria-label={view}>
            <div className="toolbar">
              <Tabs values={views} value={view} select={setView} />
              {view === 'Bills' && (
                <div className="tools">
                  <label className="search">
                    <Search size={17} />
                    <input
                      aria-label="Search"
                      placeholder="Search supplier or bill…"
                      maxLength={80}
                      value={q}
                      onChange={(event) => setQ(event.target.value)}
                    />
                    {q && (
                      <button type="button" aria-label="Clear search" onClick={() => setQ('')}>
                        <X size={16} />
                      </button>
                    )}
                  </label>
                  <Select
                    label="Filter status"
                    value={status}
                    options={[
                      { value: 'Open', label: 'To pay' },
                      { value: 'All', label: 'All bills' },
                      ...billStatuses,
                    ]}
                    onChange={(value) => {
                      setStatus(value)
                      setPage(0)
                    }}
                  />
                </div>
              )}
              {view === 'Suppliers' && canPost && ready && (
                <div className="tools">
                  <Button variant="secondary" onClick={() => setPrevious(true)}>
                    <Plus size={16} /> Add previous dues
                  </Button>
                  <Button variant="secondary" onClick={() => setSupplier('new')}>
                    <Plus size={16} /> New supplier
                  </Button>
                </div>
              )}
            </div>
            {view === 'Bills' && (
              <Bills
                data={data}
                page={page}
                setPage={setPage}
                open={setBillId}
                search={search}
                status={status}
                showAll={() => {
                  setQ('')
                  setSearch('')
                  setStatus('All')
                  setPage(0)
                }}
              />
            )}
            {view === 'Orders' && (
              <Orders
                orders={data.orders}
                canPost={canPost}
                ready={ready}
                buy={setBuying}
                addSupplier={() => setSupplier('new')}
                close={(order) => void closeOrder(order)}
                closing={working}
              />
            )}
            {view === 'Suppliers' && (
              <Suppliers suppliers={data.suppliers} canPost={canPost} edit={setSupplier} />
            )}
          </section>
          {buying && (
            <PurchaseDialog
              order={typeof buying === 'object' ? buying : undefined}
              placing={buying === 'order'}
              data={data}
              close={() => setBuying(undefined)}
              done={(message) => {
                setBuying(undefined)
                changed(message)
              }}
            />
          )}
          {previous && (
            <PreviousBillDialog
              suppliers={data.suppliers}
              today={data.today}
              close={() => setPrevious(false)}
              done={() => {
                setPrevious(false)
                void changed('Previous dues added')
              }}
            />
          )}
          {supplier && (
            <SupplierDialog
              supplier={supplier === 'new' ? undefined : supplier}
              close={() => setSupplier(undefined)}
              done={() => {
                setSupplier(undefined)
                changed('Supplier saved')
              }}
            />
          )}
          {billId && (
            <SupplierBillDialog id={billId} close={() => setBillId(undefined)} changed={changed} />
          )}
        </>
      )}
      {confirmation}
      {toast}
    </div>
  )
}

function Bills({
  data,
  page,
  setPage,
  open,
  search,
  status,
  showAll,
}: {
  data: Purchasing
  page: number
  setPage: (page: number) => void
  open: (id: string) => void
  search: string
  status: string
  showAll: () => void
}) {
  const { several, costName } = useBranches()
  if (!data.bills.length)
    return (
      <div className="finance-empty">
        <p>
          {search
            ? 'No bills match this search.'
            : status === 'Open'
              ? 'No bills to pay.'
              : status === 'All'
                ? 'No supplier bills yet. Enter one when goods arrive.'
                : `No bills are marked ${status}.`}
        </p>
        {(search || status !== 'All') && (
          <Button variant="secondary" onClick={showAll}>
            Show all bills
          </Button>
        )}
      </div>
    )
  return (
    <>
      <div className="table-wrap finance-table">
        <table>
          <thead>
            <tr>
              <th>Supplier</th>
              <th>Bill</th>
              <th>Due</th>
              <th className="amount">Amount</th>
              <th className="amount">To pay</th>
              <th>Status</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {data.bills.map((bill) => (
              <tr key={bill.id}>
                <td>
                  <strong>{bill.supplier}</strong>
                  {several && <small>{costName(bill.branch)}</small>}
                </td>
                <td data-label="Bill">
                  <span>
                    {bill.billNo}
                    <small>{bill.voucher}</small>
                  </span>
                </td>
                <td data-label="Due">{pretty(bill.due, true)}</td>
                <td className="amount" data-label="Amount">
                  {exactMoney(bill.amount)}
                </td>
                <td className="amount" data-label="To pay">
                  {exactMoney(bill.outstanding)}
                </td>
                <td data-label="Status">
                  <StatusBadge status={bill.status} />
                </td>
                <td>
                  <button
                    className="text-action"
                    aria-label={`Open bill ${bill.billNo}`}
                    onClick={() => open(bill.id)}
                  >
                    Open bill
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination
        start={page * data.pageSize}
        count={data.pageSize}
        total={data.total}
        page={page}
        last={Math.max(0, Math.ceil(data.total / data.pageSize) - 1)}
        setPage={setPage}
      />
    </>
  )
}

function Orders({
  orders,
  canPost,
  ready,
  buy,
  addSupplier,
  close,
  closing,
}: {
  orders: PurchaseOrder[]
  canPost: boolean
  // There is a supplier to order from.
  ready: boolean
  buy: (what: 'order' | 'bill' | PurchaseOrder) => void
  addSupplier: () => void
  close: (order: PurchaseOrder) => void
  // The order that is being closed.
  closing?: string
}) {
  const { several, costName } = useBranches()
  if (!orders.length)
    return (
      <div className="finance-empty">
        <p>
          No orders yet.
          {canPost &&
            (ready
              ? ' Place an order, or enter the bill if the goods are already here.'
              : ' Add a supplier first, then place an order.')}
        </p>
        {canPost &&
          (ready ? (
            <div className="finance-actions">
              <Button variant="secondary" onClick={() => buy('order')}>
                Place an order
              </Button>
              <Button variant="secondary" onClick={() => buy('bill')}>
                Enter a bill
              </Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={addSupplier}>
              Add a supplier
            </Button>
          ))}
      </div>
    )
  return (
    <div className="table-wrap finance-table">
      <table>
        <thead>
          <tr>
            <th>Supplier</th>
            <th>Items received</th>
            <th>Expected</th>
            <th className="amount">Total</th>
            <th>Status</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.id}>
              <td>
                <strong>{order.supplier}</strong>
                <small>
                  {order.voucher}, {pretty(order.ordered, true)}
                  {several && ' · ' + costName(order.branch)}
                </small>
              </td>
              <td className="wrap" data-label="Items received">
                <span>
                  {order.lines.map((line) => (
                    <span className="purchase-item" key={line.line}>
                      {line.name}: {line.received} of {line.quantity} {line.unit}
                    </span>
                  ))}
                </span>
              </td>
              <td data-label="Expected">
                {order.expected ? pretty(order.expected, true) : 'No date'}
              </td>
              <td className="amount" data-label="Total">
                {exactMoney(order.total)}
              </td>
              <td data-label="Status">{order.state}</td>
              <td>
                {canPost && ['Ordered', 'Part received'].includes(order.state) && (
                  <>
                    <button
                      className="text-action"
                      aria-label={`Enter bill for ${order.voucher}`}
                      onClick={() => buy(order)}
                    >
                      Enter bill
                    </button>
                    <button
                      className="text-action"
                      aria-label={`${order.state === 'Ordered' ? 'Cancel' : 'Close'} ${order.voucher}`}
                      disabled={!!closing}
                      onClick={() => close(order)}
                    >
                      {closing === order.id ? (
                        <Working>Closing…</Working>
                      ) : order.state === 'Ordered' ? (
                        'Cancel'
                      ) : (
                        'Close'
                      )}
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Suppliers({
  suppliers,
  canPost,
  edit,
}: {
  suppliers: Supplier[]
  canPost: boolean
  edit: (supplier: Supplier) => void
}) {
  if (!suppliers.length) return <p className="finance-empty">No suppliers yet.</p>
  return (
    <div className="table-wrap finance-table">
      <table>
        <thead>
          <tr>
            <th>Supplier</th>
            <th>Phone</th>
            <th>Email</th>
            <th className="amount">To pay</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {suppliers.map((s) => (
            <tr key={s.id}>
              <td>
                <strong>{s.name}</strong>
                {!s.active && <small>Inactive</small>}
              </td>
              <td data-label="Phone">{s.phone || '–'}</td>
              <td data-label="Email">{s.email || '–'}</td>
              <td className="amount" data-label="To pay">
                {exactMoney(s.outstanding)}
              </td>
              <td>
                {canPost && (
                  <button
                    className="text-action"
                    aria-label={'Edit ' + s.name}
                    onClick={() => edit(s)}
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
  )
}
