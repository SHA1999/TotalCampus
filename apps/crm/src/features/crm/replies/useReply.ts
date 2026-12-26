import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  answersFor,
  autoTopics,
  commonTopics,
  replyOpening,
  replyTitle,
  toQuery,
  type ReplyDraft,
  type ReplyPreview,
  type ReplyPreviewCommand,
} from '@campus/contracts'
import { request } from '@campus/api-client'
import { useConfirmation } from '@campus/ui'
import { day } from '@campus/workspace/lib/format'
import { useQuery, useSettled } from '@campus/workspace/lib/useQuery'
import type { CRMData } from '../records'
import type { Send } from '../editor/types'
import { mailProvider } from '../format'
import type { Asked } from './enquiry'

export type ReplyKind = 'answer' | 'quotation'
const later = (days: number) => day(new Date(Date.now() + days * 86400000))
const paise = (rupees: string) => Math.max(0, Math.round((Number(rupees) || 0) * 100))

// Holds what staff chose for one reply. The amounts, documents and the family's link come from the server.
export function useReply({
  data,
  lead,
  kind,
  asked,
  token,
  send,
  close,
}: {
  data: CRMData
  lead: string
  kind: ReplyKind
  asked: Asked
  token: string
  send: Send
  close: () => void
}) {
  const { crm } = data
  const e = data.enquiries.find((x) => x.id === lead)!
  const person = crm.contacts.find((c) => c.lead === lead)!
  const { ask, confirmation } = useConfirmation()
  // Sending again after a lost connection must not send the reply twice.
  const [id] = useState(() => crypto.randomUUID())
  const [grade, setGrade] = useState(e.grade ?? asked?.grade ?? null)
  const [year, setYear] = useState(asked?.year)
  const query = useQuery<ReplyDraft>(
    'crm/replies/draft' + toQuery({ lead, grade: grade ?? undefined, year }),
  )
  const draft = query.loading ? undefined : query.data
  const [ticked, setTicked] = useState(
    () => new Set<string>(kind === 'quotation' ? [autoTopics.fees] : (asked?.topics ?? [])),
  )
  const [visit, setVisit] = useState(false)
  const [link, setLink] = useState(true)
  const [subject, setSubject] = useState<string>()
  const [opening, setOpening] = useState<string>()
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [skipped, setSkipped] = useState<string[]>([])
  const [concession, setConcession] = useState('')
  const [reason, setReason] = useState('')
  const [validUntil, setValidUntil] = useState(() => later(14))
  const [remind, setRemind] = useState(true)
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const followUp = useMemo(() => later(3), [])
  const closed = e.stage === 'Admitted' || e.stage === 'Lost'

  const own = answersFor(crm.answers, grade)
  const find = (topic: string) => own.find((a) => a.topic.toLowerCase() === topic.toLowerCase())
  // The usual order of a reply first, then the school's other topics and what the email asked for.
  const fixed: string[] = [
    autoTopics.open,
    commonTopics[0],
    commonTopics[1],
    autoTopics.documents,
    autoTopics.fees,
  ]
  const auto: string[] = Object.values(autoTopics)
  const known = (t: string) => fixed.some((f) => f.toLowerCase() === t.toLowerCase())
  const topics = [
    ...fixed,
    ...own.map((a) => a.topic).filter((t) => !known(t)),
    ...(asked?.topics ?? []).filter((t) => !known(t) && !find(t)),
  ]
  const ready = (topic: string) =>
    topic === autoTopics.open
      ? !!grade
      : topic === autoTopics.documents
        ? !!draft?.documents.length
        : topic === autoTopics.fees
          ? !!draft?.plans.length
          : !!find(topic)
  const on = (topic: string) => ticked.has(topic) && ready(topic)
  const toggle = (topic: string, value: boolean) =>
    setTicked((now) => {
      const next = new Set(now)
      if (value) next.add(topic)
      else next.delete(topic)
      return next
    })

  const plans = (draft?.plans ?? []).filter((p) => !skipped.includes(p.id))
  const admission = plans.some((p) => p.admission) ? (draft?.admission ?? 0) : 0
  const quoting = on(autoTopics.fees)
  const off = quoting && admission && draft?.limit !== 0 ? paise(concession) : 0
  const total = plans.reduce((sum, p) => sum + p.total, 0) - off
  const answers = topics
    .filter((t) => !auto.includes(t) && on(t))
    .map((topic) => ({
      topic: find(topic)!.topic,
      text: texts[find(topic)!.id] ?? find(topic)!.body,
    }))
  const count = topics.filter(on).length
  const standard =
    draft && grade
      ? replyOpening(grade, draft.year, on(autoTopics.open) ? draft.open : null, count > 1)
      : ''
  const title = draft && grade ? replyTitle(grade, draft.year) : ''
  const replySubject = (asked?.subject ?? '').replace(/^(\s*re\s*:)+\s*/i, '').trim()
  const line = subject ?? (kind === 'answer' && replySubject ? 'Re: ' + replySubject : title)
  const content =
    draft && grade
      ? {
          lead,
          grade,
          year: draft.year,
          subject: line.slice(0, 140),
          opening: opening ?? standard,
          answers,
          documents: on(autoTopics.documents),
          quotation:
            quoting && plans.length
              ? {
                  plans: plans.map((p) => p.id),
                  concession: off,
                  reason: off ? reason : '',
                  validUntil,
                }
              : null,
          visit,
          apply: link && draft.apply,
        }
      : undefined

  const [preview, setPreview] = useState<ReplyPreview>()
  const [failed, setFailed] = useState('')
  const wanted = useSettled(content ? JSON.stringify(content) : '')
  useEffect(() => {
    if (!wanted) return
    let current = true
    const body: ReplyPreviewCommand = { ...JSON.parse(wanted), pdf: false }
    request<ReplyPreview>('crm/replies/preview', token, body, 'POST', true).then(
      (p) => {
        if (!current) return
        setPreview(p)
        setFailed('')
      },
      (err: Error) => current && setFailed(err.message),
    )
    return () => {
      current = false
    }
  }, [wanted, token])

  const run = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const openPdf = () => {
    if (!content?.quotation) return
    // Opened by the click itself, because browsers block a window that opens later.
    const page = window.open('', '_blank')
    void run(async () => {
      try {
        const body: ReplyPreviewCommand = { ...content, pdf: true }
        const { pdf } = await request<ReplyPreview>('crm/replies/preview', token, body, 'POST')
        if (!pdf) return
        const bytes = Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0))
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
        if (page) page.location.href = url
        setTimeout(() => URL.revokeObjectURL(url), 60000)
      } catch (err) {
        page?.close()
        throw err
      }
    })
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!content) return setError('Choose the class first.')
    if (!count && !visit && !content.opening.trim())
      return setError('Tick at least one thing to answer.')
    const provider = mailProvider(crm)
    const live = crm.staffOnly
    void run(async () => {
      if (
        live &&
        !(await ask({
          title: 'Send this reply?',
          description: `${provider} will send it to ${person.email}.`,
          action: 'Send reply',
        }))
      )
        return
      await send(
        {
          action: 'answerEnquiry',
          id,
          ...content,
          provider,
          live,
          followUp: remind && !closed ? followUp : null,
        },
        content.quotation ? 'Reply and quotation sent' : 'Reply sent',
      )
      close()
    })
  }
  return {
    admin: data.permissions.crmAdmin,
    guardian: e.guardian,
    email: person.email,
    asked,
    draft,
    loadError: query.error,
    grade,
    setGrade: (g: number) => {
      setGrade(g)
      setSkipped([])
    },
    setYear: (y: number) => {
      setYear(y)
      setSkipped([])
    },
    topics,
    auto,
    ready,
    on,
    toggle,
    find,
    visit,
    setVisit,
    link,
    setLink,
    subject: line,
    setSubject,
    opening: opening ?? standard,
    setOpening,
    answers,
    setText: (topic: string, text: string) =>
      setTexts((now) => ({ ...now, [find(topic)!.id]: text })),
    writing,
    setWriting,
    skip: (plan: string, keep: boolean) =>
      setSkipped((now) => (keep ? now.filter((p) => p !== plan) : [...now, plan])),
    skipped,
    admission,
    quoting,
    concession,
    setConcession,
    off,
    reason,
    setReason,
    validUntil,
    setValidUntil,
    total,
    remind,
    setRemind,
    followUp,
    closed,
    preview,
    failed,
    openPdf,
    submit,
    busy,
    error,
    confirmation,
  }
}
export type ReplyModel = ReturnType<typeof useReply>
