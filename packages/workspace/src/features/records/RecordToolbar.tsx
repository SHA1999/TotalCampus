import { Columns3, List, Search, X } from 'lucide-react'
import { stages, grades } from '@campus/contracts'
import { Select, Tooltip } from '@campus/ui'
import type { RecordsModel } from './useRecords'

export function RecordToolbar({ model }: { model: RecordsModel }) {
  const {
    admissions,
    follow,
    roster,

    stage,
    setStage,
    q,
    setQ,
    setPage,
    grade,
    setGrade,
    board,
    setBoard,
  } = model
  return (
    <div className="toolbar">
      <label className="search">
        <Search size={17} />
        <input
          aria-label="Search"
          placeholder={roster ? 'Search students…' : 'Search leads…'}
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setPage(0)
          }}
        />
        {q ? (
          <button
            onClick={() => {
              setQ('')
              setPage(0)
            }}
            aria-label="Clear search"
          >
            <X size={16} />
          </button>
        ) : (
          <kbd>⌘ K</kbd>
        )}
      </label>
      <div className="tools">
        {!roster && (
          <Select
            label="Filter stage"
            options={['All stages', ...stages.filter((s) => !follow || s !== 'Admitted')]}
            value={stage}
            onChange={(v) => {
              setPage(0)
              setStage(v)
            }}
          />
        )}
        <Select
          label="Filter class"
          options={['All classes', ...grades]}
          value={grade}
          onChange={(v) => {
            setPage(0)
            setGrade(v)
          }}
        />
        {admissions && (
          <div className="toggle">
            <Tooltip label="List view">
              <button
                onClick={() => setBoard(false)}
                aria-pressed={!board}

                aria-label="List view"
              >
                <List size={18} />
              </button>
            </Tooltip>
            <Tooltip label="Board view">
              <button
                onClick={() => setBoard(true)}
                aria-pressed={board}

                aria-label="Board view"
              >
                <Columns3 size={17} />
              </button>
            </Tooltip>
          </div>
        )}
      </div>
    </div>
  )
}
