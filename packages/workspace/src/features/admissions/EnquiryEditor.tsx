import { useEffect, useState } from 'react'
import { Clock3, GraduationCap, Check } from 'lucide-react'
import {
  stages,
  contactPhone,
  temperatures,
  grades,
  type Enquiry,
  sources,
  type Stage,
  type Edit,
  type Draft,
} from '@campus/contracts'
import { Button, Checkbox, Dialog, Select, Form, DatePicker } from '@campus/ui'
import { request } from '@campus/api-client'
import { day, pretty } from '../../lib/format'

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
  const [phone, setPhone] = useState(entry?.phone ?? '')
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
            ? 'Lead details'
            : locked
              ? 'Enrolment details'
              : 'Edit lead'
          : 'New lead'
      }
      close={() => {
        if (!saving) close()
      }}
    >
      <Form
        onSubmit={async (ev) => {
          ev.preventDefault()
          if (saving || locked) return
          const form = new FormData(ev.currentTarget)
          const field = (name: string) => String(form.get(name) || '').trim()
          if (!field('email') && !field('phone')) {
            setError('Enter a guardian email or mobile number.')
            return
          }
          if (!contactPhone.safeParse(field('phone')).success) {
            setError('Enter a valid 10-digit Indian mobile number.')
            return
          }
          const details = {
            email: field('email'),
            student: field('student'),
            guardian: field('guardian'),
            grade: Number(field('grade')),
            phone: field('phone'),
            source: field('source') as Draft['source'],
            followUp: field('followUp') || null,
            note: field('note'),
            profile: {
              birthDate: field('birthDate'),
              previousSchool: field('previousSchool'),
              academicYear: field('academicYear'),
              relationship: field('relationship'),
              alternatePhone: field('alternatePhone'),
              address: field('address'),
              city: field('city'),
              campaign: field('campaign'),
              interests: field('interests'),
              temperature: field('temperature') as (typeof temperatures)[number],
            },
          }
          setSaving(true)
          setError('')
          try {
            if (entry)
              await request(
                'enquiries/' + key,
                token,
                {
                  ...details,
                  contactRevision: entry.contactRevision,
                  version: entry.version,
                  stage,
                } satisfies Edit,
                'PATCH',
              )
            else
              await request('enquiries', token, {
                ...details,
                id: key,
                contact: {
                  opted: !!field('phone') && form.has('opted'),
                  consent: !!field('phone') && form.has('consent'),
                },
              } satisfies Draft)
            done(
              stage === 'Admitted'
                ? 'Student admitted. Fee and course assigned.'
                : entry
                  ? 'Lead updated'
                  : 'Lead added',
            )
          } catch (err) {
            setError((err as Error).message)
            setSaving(false)
          }
        }}
      >
        <fieldset disabled={locked || saving}>
          <div className="grid">
            <strong className="full">Guardian contact</strong>
            <small className="full muted">Enter an email address, a mobile number or both.</small>
            <label>
              Guardian email
              <input
                autoFocus
                type="email"
                name="email"
                placeholder="guardian@example.org"
                maxLength={200}
                defaultValue={entry?.email}
              />
            </label>
            <label>
              Phone number
              <input
                type="tel"
                name="phone"
                placeholder="10-digit mobile number"
                value={phone}
                onChange={(ev) => setPhone(ev.target.value)}
              />
            </label>
            <strong className="full">Student</strong>
            <label>
              Student name
              <input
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
              <Select
                required
                name="grade"
                placeholder="Select class"
                defaultValue={entry?.grade.toString()}
                options={grades.map((label, i) => ({ label, value: String(i + 1) }))}
              />
            </label>
            <label>
              Date of birth
              <input
                name="birthDate"
                type="date"
                max={day()}
                defaultValue={entry?.profile?.birthDate}
              />
            </label>
            <label>
              Academic year
              <input
                name="academicYear"
                maxLength={120}
                placeholder="2027–28"
                defaultValue={entry?.profile?.academicYear}
              />
            </label>
            <label>
              Previous school
              <input
                name="previousSchool"
                maxLength={120}
                defaultValue={entry?.profile?.previousSchool}
              />
            </label>
            <label>
              Programme interests
              <input name="interests" maxLength={120} defaultValue={entry?.profile?.interests} />
            </label>
            <strong className="full">Guardian</strong>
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
              Relationship
              <input
                name="relationship"
                maxLength={120}
                defaultValue={entry?.profile?.relationship}
              />
            </label>
            <label>
              Alternate mobile
              <input
                type="tel"
                pattern="[6-9][0-9]{9}"
                name="alternatePhone"
                defaultValue={entry?.profile?.alternatePhone}
              />
            </label>
            <label>
              City
              <input name="city" maxLength={120} defaultValue={entry?.profile?.city} />
            </label>
            <label>
              Address
              <input name="address" maxLength={300} defaultValue={entry?.profile?.address} />
            </label>
            {!entry && (
              <>
                <label className="check">
                  <Checkbox name="opted" disabled={!phone.trim()} />
                  WhatsApp opt-in
                </label>
                <label className="check">
                  <Checkbox name="consent" disabled={!phone.trim()} />
                  Call recording consent
                </label>
              </>
            )}
            <strong className="full">Qualification</strong>
            <label>
              Lead temperature
              <Select
                name="temperature"
                options={temperatures}
                defaultValue={entry?.profile?.temperature || 'Unrated'}
              />
            </label>
            <label>
              Campaign or referral
              <input name="campaign" maxLength={120} defaultValue={entry?.profile?.campaign} />
            </label>
            <label>
              Source
              <Select name="source" defaultValue={entry?.source} options={sources} />
            </label>
            <DatePicker
              label="Follow-up date"
              name="followUp"
              today={day()}
              defaultValue={entry?.followUp}
              disabled={!!locked || saving || stage === 'Admitted'}
            />
            {entry && (
              <label className="full">
                Stage
                <Select
                  name="stage"
                  value={stage}
                  onChange={(v) => setStage(v as Stage)}
                  options={stages}
                />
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
            Confirming admission locks this lead, grants the class course and creates a ₹2,500 demo
            fee.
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
                    : 'Add lead'}
            </Button>
          )}
        </footer>
      </Form>
    </Dialog>
  )
}
