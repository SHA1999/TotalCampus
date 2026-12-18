import { useEffect, useState } from 'react'
import { type Enquiry, type Enrollment } from '@campus/contracts'
import { request } from '@campus/api-client'
import { pages, todayOrLate } from '@/layouts/navigation'
import { useWorkspace } from '@/layouts/workspace'

export function useRecords(section: (typeof pages)[number]) {
  const { data, token, refresh: load, openInbox, busy: loading } = useWorkspace()
  const [stage, setStage] = useState('All stages'),
    [grade, setGrade] = useState('All classes'),
    [q, setQ] = useState(''),
    [page, setPage] = useState(0),
    [board, setBoard] = useState(false)
  const [editing, setEditing] = useState<Enquiry | 'new' | null>(null),
    [paying, setPaying] = useState<Enrollment | null>(null)
  const [lesson, setLesson] = useState<Enrollment | null>(null)
  const [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [saving, setSaving] = useState(false)
  const busy = loading || saving
  const learning = section === 'Learning'
  const admissions = section === 'Admissions',
    follow = section === 'Follow-ups',
    roster = !admissions && !follow
  function reset() {
    setStage('All stages')
    setGrade('All classes')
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
  const write = data.crm.role !== 'Viewer'
  const count = 8
  const waiting = enquiries.filter((e) => todayOrLate(e))
  const extra = students.filter((s) => !s.paid)
  const filters = (e: Enquiry) =>
    (grade === 'All classes' || grade === 'Class ' + e.grade) &&
    (stage === 'All stages' || e.stage === stage)
  const match = (str: string) => str.toLowerCase().includes(q.trim().toLowerCase())
  const list = enquiries.filter(
    (e) =>
      filters(e) &&
      match([e.student, e.guardian, e.phone, e.source].join(' ')) &&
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
  const payment = async () => {
    if (!paying || busy) return
    setError('')
    setSaving(true)
    try {
      await request('students/' + paying.id + '/demo-receipt', token, {})
      done('Demo payment recorded')
    } catch (err) {
      setError((err as Error).message)
      setPaying(null)
    } finally {
      setSaving(false)
    }
  }

  return {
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
    payment,
    notice,
  }
}
export type RecordsModel = ReturnType<typeof useRecords>
