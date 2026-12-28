'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { AssetRegister, DepreciationCommand, SchoolAsset } from '@campus/contracts'
import { Button, Select, Tabs, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { ReasonDialog, useNotice, useReport } from '@campus/workspace/features/forms/shared'
import './assets.css'

const loading = () => <LoadingOverlay />
const OwnedDialog = dynamic(() => import('./AssetDialogs').then((m) => m.OwnedDialog), { loading })
const DetailsDialog = dynamic(() => import('./AssetDialogs').then((m) => m.DetailsDialog), {
  loading,
})
const DisposeDialog = dynamic(() => import('./AssetDialogs').then((m) => m.DisposeDialog), {
  loading,
})

const monthLabel = (month: string) =>
  new Date(month + '-01').toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
// Months that have ended, newest first.
const endedMonths = (today: string) => {
  const [y, m] = today.split('-').map(Number)
  return Array.from({ length: 15 }, (_, i) =>
    new Date(Date.UTC(y, m - 2 - i, 1)).toISOString().slice(0, 7),
  )
}

export function AssetsPage() {
  const { data: workspace, token } = useWorkspace()
  const canPost = workspace.permissions.payment
  const [month, setMonth] = useState<string>()
  const { data, error, reload } = useReport<AssetRegister>(
    'erp/assets' + (month ? '?month=' + month : ''),
  )
  const [view, setView] = useState('Register')
  const [adding, setAdding] = useState(false)
  const [acting, setActing] = useState<{
    asset: SchoolAsset
    action: 'Edit' | 'Dispose' | 'Restore'
  }>()
  const [undoing, setUndoing] = useState<AssetRegister['runs'][number]>()
  // Reused on a retry, so a lost response cannot post twice.
  const [runId, setRunId] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  const { several, limited, costName } = useBranches()
  const { ask, confirmation } = useConfirmation()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="assets" />
    )
  const inUse = data.assets.filter((x) => x.status === 'In use')
  const worth = inUse.reduce((sum, x) => sum + x.cost - x.depreciated, 0)
  const noLife = inUse.filter((x) => !x.life).length
  const total = data.due.reduce((sum, x) => sum + x.amount, 0)
  const close = () => {
    setAdding(false)
    setActing(undefined)
    setUndoing(undefined)
  }
  const done = (message: string) => {
    close()
    setNotice(message)
    void reload()
  }

  async function post() {
    if (!data) return
    const sure = await ask({
      title: `Post depreciation to ${monthLabel(data.month)}?`,
      description: `This records ${exactMoney(total)} for ${data.due.length} ${data.due.length === 1 ? 'asset' : 'assets'} and fixes their useful life.`,
      action: 'Post depreciation',
    })
    if (!sure) return
    setBusy(true)
    setProblem('')
    try {
      const body = {
        id: runId,
        month: data.month,
        assets: data.due.length,
        total,
      } satisfies DepreciationCommand
      await request('erp/depreciation', token, body)
      setRunId(crypto.randomUUID())
      setNotice('Depreciation posted')
    } catch (err) {
      setProblem((err as Error).message)
    }
    await reload()
    setBusy(false)
  }
  const asset = acting?.asset
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Assets</h1>
          <p>
            {inUse.length} in use, worth {exactMoney(worth)} after depreciation.
          </p>
        </div>
        {canPost && (
          <Button onClick={() => setAdding(true)}>
            <Plus size={17} /> Add owned asset
          </Button>
        )}
      </header>
      {(problem || error) && <div role="alert">{problem || error}</div>}
      <section className="panel" aria-label={view}>
        <div className="toolbar">
          <Tabs
            values={limited ? ['Register'] : ['Register', 'Depreciation']}
            value={view}
            select={setView}
          />
          {view === 'Depreciation' && (
            <div className="tools asset-tools">
              <Select
                label="Up to the end of"
                value={data.month}
                options={endedMonths(data.today).map((m) => ({ value: m, label: monthLabel(m) }))}
                onChange={setMonth}
              />
              {canPost && (
                <Button disabled={busy || !data.due.length} onClick={() => void post()}>
                  Post depreciation
                </Button>
              )}
            </div>
          )}
        </div>
        {view === 'Register' &&
          (data.assets.length ? (
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>Asset</th>
                    <th>Location</th>
                    <th>Bought</th>
                    <th>Useful life</th>
                    <th className="amount">Cost</th>
                    <th className="amount">Worth now</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {data.assets.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.name}</strong>
                        <small>{row.code}</small>
                      </td>
                      <td data-label="Location">
                        <span>
                          {row.location || 'Not set'}
                          {several && <small>{costName(row.branch)}</small>}
                        </span>
                      </td>
                      <td data-label="Bought">
                        <span>
                          {pretty(row.acquired, true)}
                          {row.supplier && <small>{row.supplier}</small>}
                        </span>
                      </td>
                      <td data-label="Useful life">
                        {row.life
                          ? `${row.life / 12} ${row.life === 12 ? 'year' : 'years'}`
                          : 'Not set'}
                      </td>
                      <td className="amount" data-label="Cost">
                        {exactMoney(row.cost)}
                      </td>
                      <td className="amount" data-label="Worth now">
                        {row.status === 'In use' ? (
                          exactMoney(row.cost - row.depreciated)
                        ) : (
                          <span>
                            {row.status}
                            <small>{row.disposed && pretty(row.disposed, true)}</small>
                          </span>
                        )}
                      </td>
                      <td>
                        {canPost &&
                          (row.status === 'In use'
                            ? (['Edit', 'Dispose'] as const)
                            : (['Restore'] as const)
                          ).map((action) => (
                            <button
                              className="text-action"
                              key={action}
                              aria-label={`${action} ${row.code} ${row.name}`}
                              onClick={() => setActing({ asset: row, action })}
                            >
                              {action}
                            </button>
                          ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="finance-empty">
              No assets yet. Choose Asset on a supplier bill, or add one the school already owns.
            </p>
          ))}
        {view === 'Depreciation' && (
          <>
            {noLife > 0 && (
              <div className="finance-heading">
                <p>
                  {noLife} {noLife === 1 ? 'asset has' : 'assets have'} no useful life, so{' '}
                  {noLife === 1 ? 'it is' : 'they are'} not depreciated.
                </p>
              </div>
            )}
            {data.due.length ? (
              <div className="table-wrap finance-table">
                <table>
                  <thead>
                    <tr>
                      <th>Asset</th>
                      <th className="amount">To charge up to {monthLabel(data.month)}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.due.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <strong>{row.name}</strong>
                          <small>{row.code}</small>
                        </td>
                        <td className="amount" data-label="To charge">
                          {exactMoney(row.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      <td className="amount" data-label="To charge">
                        {exactMoney(total)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <p className="finance-empty">Nothing to charge up to {monthLabel(data.month)}.</p>
            )}
          </>
        )}
      </section>
      {view === 'Depreciation' && data.runs.length > 0 && (
        <section className="panel" aria-labelledby="posted-title">
          <div className="finance-heading">
            <h2 id="posted-title">Already posted</h2>
          </div>
          <div className="table-wrap finance-table">
            <table>
              <thead>
                <tr>
                  <th>Up to the end of</th>
                  <th>Assets</th>
                  <th className="amount">Amount</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.runs.map((run) => (
                  <tr key={run.id}>
                    <td>
                      <strong>{monthLabel(run.month)}</strong>
                      <small>{run.voucher}</small>
                    </td>
                    <td data-label="Assets">{run.assets}</td>
                    <td className="amount" data-label="Amount">
                      {exactMoney(run.total)}
                    </td>
                    <td>
                      {canPost && run.undoable && (
                        <button
                          className="text-action"
                          aria-label={'Reverse ' + run.voucher}
                          onClick={() => setUndoing(run)}
                        >
                          Reverse
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {adding && <OwnedDialog today={data.today} close={close} done={() => done('Asset added')} />}
      {asset && acting.action === 'Edit' && (
        <DetailsDialog asset={asset} close={close} done={() => done('Asset saved')} />
      )}
      {asset && acting.action === 'Dispose' && (
        <DisposeDialog
          asset={asset}
          today={data.today}
          close={close}
          done={() => done('Asset disposed of')}
        />
      )}
      {asset && acting.action === 'Restore' && (
        <ReasonDialog
          title={'Restore ' + asset.name}
          action="Restore asset"
          copy="This reverses the sale or scrapping on today's date, and puts the asset back in use."
          path={`erp/assets/${asset.id}/restore`}
          close={close}
          done={() => done('Asset restored')}
        />
      )}
      {undoing && (
        <ReasonDialog
          title="Reverse depreciation"
          action="Reverse depreciation"
          copy={`This reverses ${undoing.voucher} for ${exactMoney(undoing.total)} on today's date. The original stays in the journal.`}
          path={`erp/depreciation/${undoing.id}/reverse`}
          close={close}
          done={() => done('Depreciation reversed')}
        />
      )}
      {confirmation}
      {toast}
    </div>
  )
}
