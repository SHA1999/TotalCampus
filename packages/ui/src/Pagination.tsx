import { ChevronLeft, ChevronRight } from 'lucide-react'

export function Pagination({
  start,
  count,
  total,
  page,
  last,
  setPage,
}: {
  start: number
  count: number
  total: number
  page: number
  last: number
  setPage: (page: number) => void
}) {
  return (
    <div className="paginate">
      <span>
        Showing {start + 1}–{Math.min(start + count, total)} of {total}
      </span>
      <div>
        <button
          onClick={() => setPage(Math.max(0, page - 1))}
          disabled={!start}
          aria-label="Previous page"
        >
          <ChevronLeft size={16} />
        </button>
        {Array.from({ length: last + 1 }, (_, n) => n)
          .filter((n) => Math.abs(n - start / count) < 3)
          .map((n) => (
            <button
              key={n}
              aria-current={n === start / count ? 'page' : undefined}
              onClick={() => setPage(n)}
            >
              {n + 1}
            </button>
          ))}
        <button onClick={() => setPage(page + 1)} disabled={page >= last} aria-label="Next page">
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}
