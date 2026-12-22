import { useEffect, useState } from 'react'
import { classLabel, type Enquiry, type Enrollment } from '@campus/contracts'

import { pages, todayOrLate } from '../../layouts/navigation'
import { useWorkspace } from '../../layouts/workspace'

export function useRecords(section: (typeof pages)[number]) {
  const { data, token, refresh: load, openInbox, busy: loading } = useWorkspace()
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
  const { enquiries, students } = data
  const write = data.permissions.crmWrite
  const count = rows
  const owners = new Map(data.crm.contacts.map((c) => [c.lead, c.owner]))
  const waiting = enquiries.filter((e) => todayOrLate(e))
  const extra = students.filter((s) => !s.paid)
  const won = new Set(data.crm.deals.filter((d) => d.stage === 'Won').map((d) => d.lead))
  const ready = enquiries.filter((e) => won.has(e.id) && e.stage !== 'Admitted')
  const [queued, setQueued] = useState(false)
  const filters = (e: Enquiry) =>
    (grade === 'All classes' || grade === classLabel(e.grade)) &&
    (stage === 'All stages' || e.stage === stage) &&
    (source === 'All sources' || e.source === source) &&
    (owner === 'All owners' || owners.get(e.id) === owner)
  const match = (str: string) => str.toLowerCase().includes(q.trim().toLowerCase())
  const list = enquiries.filter(
    (e) =>
      filters(e) &&
      (!queued || (won.has(e.id) && e.stage !== 'Admitted')) &&
      match(
        [e.student, e.guardian, e.phone, e.source, e.email, ...Object.values(e.profile ?? {})].join(
          ' ',
        ),
      ) &&
      (!follow || (e.followUp && e.stage !== 'Admitted')),
  )
  if (follow) list.sort((a, b) => a.followUp!.localeCompare(b.followUp!))
  const people = students.filter(
    (s) =>
      (grade === 'All classes' || grade === 'Class ' + s.grade) &&
      match([s.student, s.admissionNo, s.course].join(' ')),
  )
  const total = roster ? people.length : list.length
  const last = Math.max(0, Math.ceil(total / count) - 1),
    start = Math.min(page, last) * count
  const entry = (s: Enrollment) => enquiries.find((e) => e.id === s.enquiryId)!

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
    ready,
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
    waiting,
    extra,
    students,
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
    entry,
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
