'use client'
import { Plus, Search } from 'lucide-react'
import { Button, Pagination } from '@campus/ui'
import { pages } from '../../layouts/navigation'
import { useState, type ReactNode } from 'react'
import { useRecords, type RecordsModel } from './useRecords'
import { RecordSummary } from './RecordSummary'
import { RecordToolbar } from './RecordToolbar'
import { RecordTable } from './RecordTable'
import { RecordDialogs } from './RecordDialogs'
import dynamic from 'next/dynamic'
import { LoadingPanel } from '../../layouts/Loading'

const EnquiryBoard = dynamic(() => import('./EnquiryBoard').then((m) => m.EnquiryBoard), {
  loading: () => <LoadingPanel />,
})

const help = [
  'Manage leads and track each student through admission.',
  'Plan calls and visits for open leads.',
  'Review admitted students and their class placements.',
  'Track admission fees and record simulated payments.',
  'Preview each student’s class lesson and check their progress.',
]
export function RecordsPage({
  section,
  onOpen,
  dialogs,
  bulk,
  tools,
}: {
  onOpen?: (id: string) => void
  // Actions for leads ticked in the table. Without it the table has no checkboxes.
  bulk?: (ids: string[], clear: () => void) => ReactNode
  // More buttons beside New lead. They get the leads on screen and the ticked ones.
  tools?: (model: RecordsModel, ids: string[]) => ReactNode
  section: (typeof pages)[number]
  dialogs?: (model: RecordsModel) => ReactNode
}) {
  const records = useRecords(section)
  const [ids, setIds] = useState<Set<string>>(new Set())
  const selection = bulk
    ? {
        ids,
        toggle(list: string[], on: boolean) {
          setIds((old) => {
            const next = new Set(old)
            for (const id of list)
              if (on) next.add(id)
              else next.delete(id)
            return next
          })
        },
      }
    : undefined
  const model: RecordsModel = {
    ...records,
    setEditing(value) {
      if (onOpen && value && typeof value === 'object') onOpen(value.id)
      else records.setEditing(value)
    },
  }
  const {
    error,
    write,
    admissions,
    follow,
    busy,
    setEditing,
    total,
    reset,
    board,
    start,
    count,
    page,
    last,
    setPage,
  } = model
  return (
    <>
      {(error || model.failure) && <div role="alert">{error || model.failure}</div>}
      <header className="heading">
        <div>
          <h1>{section}</h1>
          <p>{help[pages.findIndex((x) => x === section)]}</p>
        </div>
        <div className="finance-actions">
          {tools?.(model, [...ids])}
          {write && (admissions || follow) && (
            <Button disabled={busy} onClick={() => setEditing('new')}>
              <Plus size={18} />
              New lead
            </Button>
          )}
        </div>
      </header>
      <RecordSummary model={model} />
      {admissions && (model.ready > 0 || model.queued) && (
        <div className="panel won-queue">
          <strong>Won deals · {model.ready} awaiting admission</strong>
          <Button
            variant="secondary"
            onClick={() => {
              reset()
              model.setQueued(!model.queued)
            }}
          >
            {model.queued ? 'Show all leads' : 'Review leads'}
          </Button>
        </div>
      )}
      <section className="panel" aria-busy={model.loading}>
        <RecordToolbar model={model} />
        {bulk && ids.size > 0 && (
          <div className="bulk-bar" role="region" aria-label="Selected leads">
            <b>{ids.size} selected</b>
            {bulk([...ids], () => setIds(new Set()))}
            <button className="text-action" onClick={() => setIds(new Set())}>
              Clear selection
            </button>
          </div>
        )}
        {!model.loaded ? (
          !model.failure && <LoadingPanel />
        ) : total === 0 ? (
          <div className="empty">
            <Search />
            <b>No matching records</b>
            <p>Try another search or change the filters.</p>
            <Button variant="secondary" onClick={reset}>
              Clear all filters
            </Button>
          </div>
        ) : board ? (
          <EnquiryBoard model={model} />
        ) : (
          <>
            <RecordTable model={model} selection={selection} />
            <Pagination {...{ start, count, page, last, total, setPage }} />
          </>
        )}
      </section>
      <RecordDialogs model={model} />
      {dialogs?.(model)}
    </>
  )
}
