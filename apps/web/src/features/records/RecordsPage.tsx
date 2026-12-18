'use client'
import { Plus, Search } from 'lucide-react'
import { Button, Pagination } from '@campus/ui'
import { pages } from '@/layouts/navigation'
import { useRecords } from '@/features/records/useRecords'
import { RecordSummary } from '@/features/records/RecordSummary'
import { RecordToolbar } from '@/features/records/RecordToolbar'
import { EnquiryBoard } from '@/features/records/EnquiryBoard'
import { RecordTable } from '@/features/records/RecordTable'
import { RecordDialogs } from '@/features/records/RecordDialogs'

const help = [
  'Manage enquiries and track each student through admission.',
  'Plan calls and visits for open enquiries.',
  'Review admitted students and their class placements.',
  'Track admission fees and record simulated payments.',
  'Preview each student’s class lesson and check their progress.',
]
export function RecordsPage({ section }: { section: (typeof pages)[number] }) {
  const model = useRecords(section)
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
      {error && <div role="alert">{error}</div>}
      <header className="heading">
        <div>
          <h1>{section}</h1>
          <p>{help[pages.findIndex((x) => x === section)]}</p>
        </div>
        {write && (admissions || follow) && (
          <Button disabled={busy} onClick={() => setEditing('new')}>
            <Plus size={18} />
            New enquiry
          </Button>
        )}
      </header>
      <RecordSummary model={model} />
      <section className="panel">
        <RecordToolbar model={model} />
        {total === 0 ? (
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
            <RecordTable model={model} />
            <Pagination {...{ start, count, page, last, total, setPage }} />
          </>
        )}
      </section>
      <RecordDialogs model={model} />
    </>
  )
}
