import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CalendarClock,
  Check,
  ChevronDown,
  Clock3,
  Globe2,
  GraduationCap,
  MapPin,
  Megaphone,
  Phone,
  UsersRound,
  X,
} from 'lucide-react'
import {
  stages,
  grades,
  sources,
  type Enquiry,
  type Stage,
  type Edit,
  type Draft,
} from '@campus/contracts'
const dates = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
export const day = (d = new Date()) => dates.format(d)
export const pretty = (date: string, year = false) =>
  new Date(date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'Asia/Kolkata',
  })
export const money = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(paise / 100)
export const short = (s: string) =>
  s
    .split(/\s+/)
    .slice(0, 2)
    .map((t) => t[0])
    .join('')
    .toUpperCase()
export function Avatar({ name }: { name: string }) {
  const n = Array.from(name).reduce((v, ch) => v + ch.charCodeAt(0), 0) % 6
  return (
    <span aria-hidden className={'avatar tone' + n}>
      {short(name)}
    </span>
  )
}
export function StageBadge({ stage }: { stage: Stage }) {
  return (
    <span className={'badge s' + stages.indexOf(stage)}>
      <i />
      {stage}
    </span>
  )
}
export function Source({ source }: { source: Enquiry['source'] }) {
  const Icon = [Globe2, UsersRound, MapPin, Phone, Megaphone][sources.indexOf(source)]
  return (
    <span className="source">
      <Icon size={15} />
      {source}
    </span>
  )
}
export function DateText({ entry: e }: { entry: Enquiry }) {
  if (!e.followUp || e.stage === 'Admitted') return <span className="muted">—</span>
  const overdue = e.followUp < day()
  return (
    <span className={'due ' + (overdue ? 'overdue' : e.followUp === day() ? 'today' : '')}>
      <CalendarClock size={15} />
      {e.followUp === day() ? 'Today' : pretty(e.followUp)}
      {overdue ? ' · Late' : ''}
    </span>
  )
}
export function Sparkline({ list, idx }: { list: Enquiry[]; idx: number }) {
  const counts = Array<number>(16).fill(0)
  const today = Date.parse(day())
  for (const row of list) {
    const age = Math.floor((today - Date.parse(day(new Date(row.created)))) / 86400000)
    if (age >= 0 && age < 16) counts[15 - age]++
  }
  const series = counts.slice(2).map((_, i) => counts.slice(i, i + 3).reduce((a, b) => a + b, 0))
  const peak = Math.max(1, ...series)
  let path = 'M1 ' + (34 - (28 * series[0]) / peak)
  for (let i = 1; i < 14; i++) {
    const x = 1 + 7 * i,
      y = 34 - (28 * series[i]) / peak,
      p = 34 - (28 * series[i - 1]) / peak
    path += ' C' + (x - 3.5) + ' ' + p + ' ' + (x - 3.5) + ' ' + y + ' ' + x + ' ' + y
  }
  return (
    <svg
      viewBox="0 0 94 41"
      className="spark"
      role="img"
      aria-label="Enquiries in this group by creation date, 3-day rolling counts within 14 days"
    >
      <defs>
        <linearGradient id={'fill' + idx} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity=".24" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + ' V41 H1Z'} fill={'url(#fill' + idx + ')'} />
      <path d={path} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" fill="none" />
    </svg>
  )
}
export function Dialog({
  children,
  close,
  title,
}: {
  children: ReactNode
  close: () => void
  title: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-inside">
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export async function request<T>(
  url: string,
  token?: string,
  data?: unknown,
  method?: string,
): Promise<T> {
  const response = await fetch('/api/' + url, {
    method: method ?? (data ? 'POST' : 'GET'),
    cache: 'no-store',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(data ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (!response.ok) {
    const info = await response.json().catch(() => null)
    throw Error(info?.message || 'The demo API is unavailable. Check that it is running.')
  }
  return response.json()
}
export function Editor({
  readonly,
  inbox,
  entry,
  token,
  close,
  done,
}: {
  readonly?: boolean
  inbox?: () => void
  entry?: Enquiry
  token: string
  close: () => void
  done: (msg: string) => void
}) {
  const [key] = useState(() => entry?.id || crypto.randomUUID())
  const [stage, setStage] = useState<Stage>(entry?.stage || 'New')
  const [saving, setSaving] = useState(false),
    [error, setError] = useState('')
  const [history, setHistory] = useState<{ summary: string; created: string }[]>([])
  const locked = readonly || entry?.stage === 'Admitted'
  useEffect(() => {
    if (entry)
      request<typeof history>('enquiries/' + entry.id + '/activity', token)
        .then(setHistory)
        .catch(() => setError('Activity could not be loaded.'))
  }, [entry, token])
  return (
    <Dialog
      title={
        entry
          ? readonly
            ? 'Enquiry details'
            : locked
              ? 'Enrolment details'
              : 'Edit enquiry'
          : 'New enquiry'
      }
      close={() => {
        if (!saving) close()
      }}
    >
      <form
        onSubmit={async (ev) => {
          ev.preventDefault()
          if (saving || locked) return
          const form = new FormData(ev.currentTarget)
          const field = (name: string) => String(form.get(name) || '').trim()
          const details = {
            student: field('student'),
            guardian: field('guardian'),
            grade: Number(field('grade')),
            phone: field('phone'),
            source: field('source') as Draft['source'],
            followUp: field('followUp') || null,
            note: field('note'),
          }
          setSaving(true)
          setError('')
          try {
            if (entry)
              await request(
                'enquiries/' + key,
                token,
                { ...details, version: entry.version, stage } satisfies Edit,
                'PATCH',
              )
            else await request('enquiries', token, { ...details, id: key } satisfies Draft)
            done(
              stage === 'Admitted'
                ? 'Student admitted. Fee and course assigned.'
                : entry
                  ? 'Enquiry updated'
                  : 'Enquiry added',
            )
          } catch (err) {
            setError((err as Error).message)
            setSaving(false)
          }
        }}
      >
        <fieldset disabled={locked || saving}>
          <div className="grid">
            <label>
              Student name
              <input
                autoFocus
                name="student"
                required
                minLength={2}
                maxLength={80}
                defaultValue={entry?.student}
                placeholder="Full name"
              />
            </label>
            <label>
              Class
              <select required name="grade" defaultValue={entry?.grade || ''}>
                <option value="" disabled>
                  Select class
                </option>
                {grades.map((g, i) => (
                  <option value={i + 1} key={g}>
                    {g}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Guardian name
              <input
                required
                minLength={2}
                maxLength={80}
                name="guardian"
                defaultValue={entry?.guardian}
                placeholder="Full name"
              />
            </label>
            <label>
              Phone number
              <input
                name="phone"
                type="tel"
                placeholder="10-digit mobile number"
                required
                pattern="[6-9][0-9]{9}"
                title="Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9"
                defaultValue={entry?.phone}
              />
            </label>
            <label>
              Source
              <select name="source" defaultValue={entry?.source}>
                {sources.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              Follow-up date
              <input
                name="followUp"
                type="date"
                defaultValue={entry?.followUp || ''}
                disabled={stage === 'Admitted'}
              />
            </label>
            {entry && (
              <label className="full">
                Stage
                <select
                  name="stage"
                  value={stage}
                  onChange={(ev) => setStage(ev.target.value as Stage)}
                >
                  {stages.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="full">
              Notes
              <textarea
                name="note"
                maxLength={500}
                rows={3}
                placeholder="Add a note for the admissions team"
                defaultValue={entry?.note}
              />
            </label>
          </div>
        </fieldset>
        {stage === 'Admitted' && !locked && (
          <div className="notice">
            <GraduationCap size={22} />
            Confirming admission locks this enquiry, grants the class course and creates a ₹2,500
            demo fee.
          </div>
        )}
        {history.length > 0 && (
          <section className="history">
            <strong>Recent activity</strong>
            {history.slice(0, 3).map((h, i) => (
              <p key={i}>
                <Clock3 size={14} />
                {h.summary}
                <span>{pretty(h.created)}</span>
              </p>
            ))}
          </section>
        )}
        {error && <div role="alert">{error}</div>}
        <footer>
          {inbox && (
            <button
              type="button"
              className="text-action to-inbox"
              onClick={inbox}
              disabled={saving}
            >
              Open inbox
            </button>
          )}
          <button type="button" className="secondary" onClick={close} disabled={saving}>
            {locked ? 'Close' : 'Cancel'}
          </button>
          {!locked && (
            <button className="primary" disabled={saving}>
              <Check size={16} />
              {saving
                ? 'Saving…'
                : stage === 'Admitted'
                  ? 'Confirm admission'
                  : entry
                    ? 'Save changes'
                    : 'Add enquiry'}
            </button>
          )}
        </footer>
      </form>
    </Dialog>
  )
}
export function Select({
  value,
  onChange,
  options,
  label,
}: {
  value: string
  onChange: (v: string) => void
  options: readonly string[]
  label: string
}) {
  return (
    <label className="pick">
      <select aria-label={label} value={value} onChange={(ev) => onChange(ev.target.value)}>
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <ChevronDown size={14} />
    </label>
  )
}
