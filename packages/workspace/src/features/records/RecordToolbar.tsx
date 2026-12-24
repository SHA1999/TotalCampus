import { useState } from 'react'
import { Columns3, List, Search, X } from 'lucide-react'
import { classLabel, stages, grades, leadOwners, sources, type Command } from '@campus/contracts'
import { Select, Tooltip } from '@campus/ui'
import { request } from '@campus/api-client'
import { allBranches, BranchFilter } from '../branches/Branches'
import type { RecordsModel } from './useRecords'

// Named filter sets for the lead lists, saved per person.
function SavedViews({ model }: { model: RecordsModel }) {
  const { data, section, current: filters, apply, token, load } = model
  const views = data.crm.views.filter((v) => v.page === section)
  // The view whose filters are showing now, if any.
  const same = (f: Omit<typeof filters, 'branch'> & { branch?: string }) =>
    (Object.keys(filters) as (keyof typeof filters)[]).every(
      (k) => (f[k] ?? allBranches) === filters[k],
    )
  const current = views.find((v) => same(v.filters))?.id ?? ''
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const run = async (cmd: Command) => {
    setError('')
    try {
      await request('crm', token, cmd)
      await load()
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }
  if (!data.permissions.crmWrite) return null
  return (
    <div className="saved-views">
      {views.length > 0 && (
        <Select
          label="Saved views"
          placeholder="Saved views"
          value={current}
          options={views.map((v) => ({ value: v.id, label: v.name }))}
          onChange={(id) => {
            const v = views.find((x) => x.id === id)
            if (v) apply(v.filters)
          }}
        />
      )}
      {current && (
        <button
          className="text-action danger"
          onClick={async () => {
            await run({ action: 'removeView', id: current })
          }}
        >
          Delete view
        </button>
      )}
      {naming ? (
        <form
          className="view-name"
          onSubmit={async (e) => {
            e.preventDefault()
            if (
              await run({
                action: 'view',
                id: crypto.randomUUID(),
                page: section as 'Leads' | 'Follow-ups',
                name: name.trim(),
                filters: { ...filters, q: filters.q.trim().slice(0, 140) },
              })
            ) {
              setNaming(false)
              setName('')
            }
          }}
        >
          <input
            aria-label="View name"
            placeholder="View name"
            required
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          <button className="text-action">Save</button>
          <button type="button" className="text-action" onClick={() => setNaming(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button className="text-action" onClick={() => setNaming(true)}>
          Save view
        </button>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  )
}

export function RecordToolbar({ model }: { model: RecordsModel }) {
  const {
    admissions,
    follow,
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
          placeholder="Search leads…"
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
        <Select
          label="Filter stage"
          options={['All stages', ...stages.filter((s) => !follow || s !== 'Admitted')]}
          value={stage}
          onChange={(v) => {
            setPage(0)
            setStage(v)
          }}
        />
        <Select
          label="Filter source"
          options={['All sources', ...sources]}
          value={model.source}
          onChange={(v) => {
            setPage(0)
            model.setSource(v)
          }}
        />
        <BranchFilter
          undecided
          value={model.branch}
          onChange={(v) => {
            setPage(0)
            model.setBranch(v)
          }}
        />
        {model.data.crm.team.length > 0 && (
          <Select
            label="Filter owner"
            options={[
              { value: 'All owners', label: 'All owners' },
              ...leadOwners(model.data.crm.team).map((m) => ({ value: m.login, label: m.name })),
            ]}
            value={model.owner}
            onChange={(v) => {
              setPage(0)
              model.setOwner(v)
            }}
          />
        )}
        <Select
          label="Filter class"
          options={['All classes', ...grades, classLabel(null)]}
          value={grade}
          onChange={(v) => {
            setPage(0)
            setGrade(v)
          }}
        />
        {!board && (
          <Select
            label="Rows per page"
            options={[8, 25, 50, 100].map((n) => ({ value: String(n), label: n + ' per page' }))}
            value={String(model.rows)}
            onChange={(v) => {
              setPage(0)
              model.setRows(Number(v))
            }}
          />
        )}
        <SavedViews model={model} />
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
