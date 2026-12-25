import { useEffect, useState } from 'react'
import {
  classFromTitle,
  classLabel,
  toQuery,
  type CRMRecords,
  type Enquiry,
  type LeadPage,
  type LeadSummary,
} from '@campus/contracts'
import { request } from '@campus/api-client'
import { allBranches } from '../branches/Branches'
import { useWorkspace } from '../../layouts/workspace'
import { useQuery, useSettled } from '../../lib/useQuery'

export type LeadSection = 'Leads' | 'Follow-ups'

// A lead on its own, for a screen that only knows its ID.
export async function findLead(id: string, token: string) {
  const found = await request<CRMRecords>('crm/records?view=leads&leads=' + id, token)
  return found.enquiries.find((e) => e.id === id)
}

export function useRecords(section: LeadSection) {
  const { data, token, refresh: load, openInbox, busy: loading, version } = useWorkspace()
  const [stage, setStage] = useState('All stages'),
    [grade, setGrade] = useState('All classes'),
    [q, setQ] = useState(''),
    [page, setPage] = useState(0),
    [board, setBoard] = useState(false),
    [source, setSource] = useState('All sources'),
    [owner, setOwner] = useState('All owners'),
    [branch, setBranch] = useState(allBranches),
    [rows, setRows] = useState(8)
  const [editing, setEditing] = useState<Enquiry | 'new' | null>(null)
  const [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [saving, setSaving] = useState(false)
  const busy = loading || saving
  const admissions = section === 'Leads',
    follow = section === 'Follow-ups'
  function reset() {
    setQueued(false)
    setStage('All stages')
    setGrade('All classes')
    setSource('All sources')
    setOwner('All owners')
    setBranch(allBranches)
    setQ('')
    setPage(0)
  }
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])
  function done(message: string) {
    setEditing(null)
    setNotice(message)
    reload()
  }
  const reload = () => {
    reset()
    void load()
  }
  const write = data.permissions.crmWrite
  const count = rows
  const [queued, setQueued] = useState(false)
  // A board shows the first leads of every stage and grows on request.
  const [depth, setDepth] = useState(50)
  const search = useSettled(q)
  const pick = (value: string, every: string) => (value === every ? undefined : value)
  const filters = {
    q: search,
    // Leads added in bulk may have no class yet. The server knows them as class 0.
    grade: grade === classLabel(null) ? 0 : classFromTitle(grade),
  }
  const at = (admissions && board) || page < 0 ? 0 : page
  const leads = useQuery<LeadPage>(
    'leads' +
      toQuery({
        ...filters,
        section,
        stage: pick(stage, 'All stages'),
        source: pick(source, 'All sources'),
        owner: pick(owner, 'All owners'),
        branch: pick(branch, allBranches),
        won: queued,
        board: admissions && board,
        page: at,
        size: admissions && board ? depth : count,
      }),
    version,
  )
  const summary = useQuery<LeadSummary>(admissions ? 'leads/summary' : undefined, version).data
  const list = leads.data?.rows ?? []
  const total = leads.data?.total ?? 0
  const last = Math.max(0, Math.ceil(total / count) - 1),
    start = Math.min(page, last) * count
  // Fewer rows than before can leave the page number past the end.
  const loaded = !!leads.data
  useEffect(() => {
    if (loaded && page > last) setPage(last)
  }, [loaded, page, last])

  // The filters a saved view stores, and how to bring them back.
  const current = { q, stage, grade, source, owner, branch, rows }
  function apply(f: Omit<typeof current, 'branch'> & { branch?: string }) {
    setQueued(false)
    setQ(f.q)
    setStage(f.stage)
    setGrade(f.grade)
    setSource(f.source)
    setOwner(f.owner)
    setBranch(f.branch ?? allBranches)
    setRows(f.rows)
    setPage(0)
  }
  return {
    loaded,
    loading: leads.loading || q.trim() !== search,
    failure: leads.error,
    ready: summary?.ready ?? 0,
    summary,
    lanes: leads.data?.lanes ?? {},
    more: depth < 200 ? () => setDepth((n) => Math.min(200, n + 50)) : undefined,
    current,
    apply,
    source,
    setSource,
    owner,
    setOwner,
    branch,
    setBranch,
    rows,
    setRows,
    data,
    queued,
    setQueued,
    permissions: data.permissions,
    section,
    write,
    admissions,
    follow,
    busy,
    setEditing,
    reset,
    reload,
    stage,
    setStage,
    q,
    setQ,
    setPage,
    grade,
    setGrade,
    board,
    setBoard,
    list,
    start,
    count,
    total,
    last,
    page,
    error,
    editing,
    openInbox,
    token,
    done,
    load,
    setSaving,
    setError,
    notice,
  }
}
export type RecordsModel = ReturnType<typeof useRecords>
