import { useEffect, useState } from 'react'
import {
  classLabel,
  toQuery,
  type CRMRecords,
  type Enquiry,
  type Enrollment,
  type LeadPage,
  type LeadSummary,
  type StudentPage,
  type StudentSummary,
} from '@campus/contracts'
import { request } from '@campus/api-client'
import { pages } from '../../layouts/navigation'
import { useWorkspace } from '../../layouts/workspace'
import { useQuery, useSettled } from '../../lib/useQuery'

// A lead on its own, for a screen that only knows its ID.
export async function findLead(id: string, token: string) {
  const found = await request<CRMRecords>('crm/records?view=leads&leads=' + id, token)
  return found.enquiries.find((e) => e.id === id)
}

export function useRecords(section: (typeof pages)[number]) {
  const {
    data,
    token,
    refresh: load,
    openInbox,
    busy: loading,
    version,
    standalone,
  } = useWorkspace()
  const [stage, setStage] = useState('All stages'),
    [grade, setGrade] = useState('All classes'),
    [q, setQ] = useState(''),
    [page, setPage] = useState(0),
    [board, setBoard] = useState(false),
    [source, setSource] = useState('All sources'),
    [owner, setOwner] = useState('All owners'),
    [rows, setRows] = useState(8)
  const [editing, setEditing] = useState<Enquiry | 'new' | null>(null),
    [paying, setPaying] = useState<Enrollment | null>(null)
  const [lesson, setLesson] = useState<Enrollment | null>(null)
  const [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [saving, setSaving] = useState(false)
  const busy = loading || saving
  const learning = section === 'Learning'
  const admissions = section === 'Leads',
    follow = section === 'Follow-ups',
    roster = !admissions && !follow
  function reset() {
    setQueued(false)
    setStage('All stages')
    setGrade('All classes')
    setSource('All sources')
    setOwner('All owners')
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
    setPaying(null)
    setNotice(message)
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
    grade: grade === classLabel(null) ? '0' : pick(grade, 'All classes')?.slice(6),
  }
  const at = (admissions && board) || page < 0 ? 0 : page
  const leads = useQuery<LeadPage>(
    roster
      ? undefined
      : 'leads' +
          toQuery({
            ...filters,
            section,
            stage: pick(stage, 'All stages'),
            source: pick(source, 'All sources'),
            owner: pick(owner, 'All owners'),
            won: queued,
            board: admissions && board,
            page: at,
            size: admissions && board ? depth : count,
          }),
    version,
  )
  const students = useQuery<StudentPage>(
    roster ? 'students' + toQuery({ ...filters, page: at, size: count }) : undefined,
    version,
  )
  const summary = useQuery<LeadSummary>(admissions ? 'leads/summary' : undefined, version).data
  const totals = useQuery<StudentSummary>(roster ? 'students/summary' : undefined, version).data
  const shown = roster ? students : leads
  const list = leads.data?.rows ?? []
  const people = students.data?.rows ?? []
  const total = shown.data?.total ?? 0
  const last = Math.max(0, Math.ceil(total / count) - 1),
    start = Math.min(page, last) * count
  // Fewer rows than before can leave the page number past the end.
  const loaded = !!shown.data
  useEffect(() => {
    if (loaded && page > last) setPage(last)
  }, [loaded, page, last])
  // The lead of a student opens beside the list. The ERP on its own address has no leads.
  const leadOf = (s: Enrollment) => (standalone === 'ERP' ? undefined : s.enquiryId)
  function openLead(id: string) {
    findLead(id, token)
      .then((lead) => lead && setEditing(lead))
      .catch((err) => setError((err as Error).message))
  }

  // The filters a saved view stores, and how to bring them back.
  const current = { q, stage, grade, source, owner, rows }
  function apply(f: typeof current) {
    setQueued(false)
    setQ(f.q)
    setStage(f.stage)
    setGrade(f.grade)
    setSource(f.source)
    setOwner(f.owner)
    setRows(f.rows)
    setPage(0)
  }
  return {
    loaded,
    loading: shown.loading || q.trim() !== search,
    failure: shown.error,
    ready: summary?.ready ?? 0,
    summary,
    totals,
    lanes: leads.data?.lanes ?? {},
    more: depth < 200 ? () => setDepth((n) => Math.min(200, n + 50)) : undefined,
    leadOf,
    openLead,
    current,
    apply,
    source,
    setSource,
    owner,
    setOwner,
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
    roster,
    busy,
    setEditing,
    reset,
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
    learning,
    setLesson,
    setPaying,
    start,
    count,
    people,
    total,
    last,
    page,
    error,
    editing,
    openInbox,
    token,
    done,
    lesson,
    load,
    paying,
    setSaving,
    setError,
    notice,
  }
}
export type RecordsModel = ReturnType<typeof useRecords>
