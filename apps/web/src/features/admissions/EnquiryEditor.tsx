import { useEffect, useState } from 'react'
import { Clock3, GraduationCap, Check } from 'lucide-react'
import {
  stages,
  grades,
  type Enquiry,
  sources,
  type Stage,
  type Edit,
  type Draft,
} from '@campus/contracts'
import { Button, Dialog } from '@campus/ui'
import { request } from '@campus/api-client'
import { pretty } from '@/lib/format'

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
          <Button type="button" variant="secondary" onClick={close} disabled={saving}>
            {locked ? 'Close' : 'Cancel'}
          </Button>
          {!locked && (
            <Button disabled={saving}>
              <Check size={16} />
              {saving
                ? 'Saving…'
                : stage === 'Admitted'
                  ? 'Confirm admission'
                  : entry
                    ? 'Save changes'
                    : 'Add enquiry'}
            </Button>
          )}
        </footer>
      </form>
    </Dialog>
  )
}
