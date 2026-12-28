'use client'
import { useState } from 'react'
import type { StockItem, StockMovement } from '@campus/contracts'
import { Button, Dialog } from '@campus/ui'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { ReasonDialog, useReport } from '@campus/workspace/features/forms/shared'

export function HistoryDialog({
  item,
  canPost,
  close,
  changed,
}: {
  item: StockItem
  canPost: boolean
  close: () => void
  changed: () => void
}) {
  const { data, error, reload } = useReport<StockMovement[]>('erp/stock/' + item.id)
  const [undoing, setUndoing] = useState<StockMovement>()
  if (undoing)
    return (
      <ReasonDialog
        title="Undo stock entry"
        action="Undo entry"
        copy={`This puts ${item.name} back to what it was before the ${undoing.kind.toLowerCase()} entry, on today's date. The original stays in the history.`}
        path={`erp/stock-entries/${undoing.id}/undo`}
        close={() => setUndoing(undefined)}
        done={() => {
          setUndoing(undefined)
          void reload()
          changed()
        }}
      />
    )
  return (
    <Dialog title={item.name + ' history'} close={close}>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {!data ? (
        !error && <LoadingPanel label="history" />
      ) : (
        <div className="finance-bill">
          {data.length ? (
            <div className="finance-rows">
              {data.map((row) => (
                <div key={row.id}>
                  <span className={row.reversed ? 'finance-reversed' : undefined}>
                    {row.kind} · {row.quantity > 0 ? '+' : '−'}
                    {Math.abs(row.quantity)} {item.unit} · {exactMoney(Math.abs(row.value))}
                    <small>
                      {pretty(row.posted, true)} · {row.note} · {row.voucher}
                      {row.actor && ` · By ${row.actor}`}
                    </small>
                  </span>
                  <span className="finance-actions">
                    {row.balance} left
                    {canPost && row.undoable && (
                      <button className="text-action" onClick={() => setUndoing(row)}>
                        Undo
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="finance-copy">Nothing has moved yet.</p>
          )}
          {data.length === 100 && <p className="finance-copy">Showing the latest 100 entries.</p>}
        </div>
      )}
      <footer>
        <Button variant="secondary" onClick={close}>
          Done
        </Button>
      </footer>
    </Dialog>
  )
}
