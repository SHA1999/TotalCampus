'use client'
import { useState } from 'react'
import { Search, X } from 'lucide-react'
import { classTitle, sizedName, toQuery, type GoodsBills as Page } from '@campus/contracts'
import { Pagination } from '@campus/ui'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { useQuery, useSettled } from '@campus/workspace/lib/useQuery'
import { StatusBadge } from '../billing/StatusBadge'

// Bills with uniforms or books on them, from sales and from fee plans.
export function GoodsBills({
  view,
  changes,
  open,
}: {
  view: 'Waiting' | 'All'
  // Goes up after a change, to load the list again.
  changes: number
  open: (id: string) => void
}) {
  const [q, setQ] = useState('')
  const search = useSettled(q)
  // The page belongs to one search, so a new search starts at its first page.
  const [at, setAt] = useState({ search: '', page: 0 })
  const page = at.search === search ? at.page : 0
  const { data, error, reload } = useQuery<Page>(
    'erp/shop/bills' + toQuery({ q: search, view, page }),
    changes,
  )
  return (
    <section className="panel" aria-label={view === 'Waiting' ? 'To hand over' : 'All sales'}>
      <div className="toolbar">
        <label className="search">
          <Search size={17} />
          <input
            aria-label="Search"
            placeholder="Search student or bill…"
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
      </div>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {!data ? (
        !error && <LoadingPanel label="sales" />
      ) : data.bills.length ? (
        <>
          <div className="table-wrap finance-table">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Bill</th>
                  <th>{view === 'Waiting' ? 'To hand over' : 'Items'}</th>
                  <th className="amount">Balance</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.bills.map((bill) => (
                  <tr key={bill.id}>
                    <td>
                      <span>
                        <strong>{bill.student}</strong>
                        <small>
                          {bill.admissionNo} · {classTitle(bill.grade)}
                        </small>
                      </span>
                    </td>
                    <td data-label="Bill">
                      <span>
                        {bill.label}
                        <small>
                          {bill.voucher} · {pretty(bill.issued, true)}
                        </small>
                      </span>
                    </td>
                    <td className="wrap" data-label={view === 'Waiting' ? 'To hand over' : 'Items'}>
                      {bill.goods
                        .map((x) => ({
                          name: sizedName(x.name, x.size),
                          count: view === 'Waiting' ? x.quantity - x.handed : x.quantity,
                        }))
                        .filter((x) => x.count > 0)
                        .map((x) => `${x.count} × ${x.name}`)
                        .join(', ')}
                    </td>
                    <td className="amount" data-label="Balance">
                      {exactMoney(bill.outstanding)}
                    </td>
                    <td data-label="Status">
                      <StatusBadge status={bill.status} />
                    </td>
                    <td>
                      <button
                        className="text-action"
                        aria-label={`Open bill ${bill.voucher}`}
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
            setPage={(next) => setAt({ search, page: next })}
          />
        </>
      ) : (
        <p className="finance-empty">
          {search
            ? 'Nothing matches this search.'
            : view === 'Waiting'
              ? 'Everything has been handed over.'
              : 'No uniforms or books sold yet.'}
        </p>
      )}
    </section>
  )
}
