import { useCallback, useEffect, useRef, useState } from 'react'
import { Clock3, Check } from 'lucide-react'
import {
  classOptions,
  type CRMRecords,
  type LeadTwin,
  classLabel,
  stages,
  contactPhone,
  temperatures,
  type Enquiry,
  sources,
  type Stage,
  type Edit,
  type Draft,
  type LeadEvent,
  type KnownParent,
} from '@campus/contracts'
import { Button, Checkbox, Dialog, Select, Form, DatePicker } from '@campus/ui'
import { Refused, request } from '@campus/api-client'
import { day, pretty } from '../../lib/format'
import { mergeEdit } from './mergeEdit'
import { KnownFamily } from '../families/KnownFamily'
import { branchOptions, useBranches } from '../branches/Branches'
import { useWorkspace } from '../../layouts/workspace'

// The star is for the eye. The field itself tells assistive technology that it is required.
function Required({ children }: { children: string }) {
  return (
    <span>
      {children}{' '}
      <span className="required-mark" aria-hidden="true">
        *
      </span>
    </span>
  )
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
  // stale: someone else saved the lead meanwhile, so what is on the page behind is old.
  close: (stale?: boolean) => void
  done: (msg: string) => void
}) {
  const { data } = useWorkspace()
  const branches = useBranches()
  const [key] = useState(() => entry?.id || crypto.randomUUID())
  const [phone, setPhone] = useState(entry?.phone ?? '')
  const [student, setStudent] = useState(entry?.student ?? '')
  const [parent, setParent] = useState<KnownParent | null>(null)
  const guardian = useRef<HTMLInputElement>(null)
  const chooseParent = useCallback((p: KnownParent | null) => {
    setParent(p)
    if (p && guardian.current) guardian.current.value = p.name
  }, [])
  const [stage, setStage] = useState<Stage>(entry?.stage || 'New')
  const [saving, setSaving] = useState(false),
    [error, setError] = useState('')
  const [history, setHistory] = useState<LeadEvent[]>([])
  const [duplicate, setDuplicate] = useState<LeadTwin>()
  // The lead as someone else saved it while this form was open.
  const [latest, setLatest] = useState<Enquiry>()
  const findTwin = (e: { student: string; phone: string; email: string }) =>
    request<{ twin: LeadTwin | null }>('leads/twin', token, e)
      .then((r) => r.twin)
      .catch(() => null)
  const locked = readonly || entry?.stage === 'Admitted'
  useEffect(() => {
    if (entry)
      request<typeof history>('enquiries/' + entry.id + '/activity', token)
        .then(setHistory)
        .catch(() => setError('Activity could not be loaded.'))
  }, [entry, token])
  return (
    <Dialog
      size="wide"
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
        if (!saving) close(!!latest)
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
          if (!entry && !duplicate) {
            const mobile = contactPhone.parse(field('phone'))
            const email = field('email')
            // The server checks again when it saves, so a failed lookup does not stop the lead.
            setSaving(true)
            const twin = await findTwin({ student: field('student'), phone: mobile, email })
            setSaving(false)
            if (twin) {
              setDuplicate(twin)
              return
            }
          }
          const details = {
            email: field('email'),
            student: field('student'),
            guardian: field('guardian'),
            grade: Number(field('grade')) || null,
            phone: field('phone'),
            source: field('source') as Draft['source'],
            // Only asked when the school has several branches.
            ...(branches.several ? { branchId: field('branch') || null } : {}),
            followUp: field('followUp') || null,
            note: field('note'),
            referredBy: field('referredBy'),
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
            if (entry) {
              const mine = {
                ...details,
                stage,
                lostReason: stage === 'Lost' ? field('lostReason') : '',
              }
              const save = (from: Enquiry) =>
                request(
                  'enquiries/' + key,
                  token,
                  {
                    ...(from === entry ? mine : mergeEdit(mine, entry, from).merged),
                    contactRevision: from.contactRevision,
                    version: from.version,
                  } satisfies Edit,
                  'PATCH',
                )
              try {
                await save(latest ?? entry)
              } catch (err) {
                if (!(err instanceof Refused) || err.status !== 409) throw err
                // Someone else saved this lead first. Keep both people's work where it does not clash.
                const now = (
                  await request<CRMRecords>('crm/records?view=leads&leads=' + key, token)
                ).enquiries.find((x) => x.id === key)
                const before = latest ?? entry
                if (
                  !now ||
                  now.stage === 'Admitted' ||
                  (now.version === before.version && now.contactRevision === before.contactRevision)
                )
                  throw err
                const { both } = mergeEdit(mine, entry, now)
                setLatest(now)
                if (both.length) {
                  setError(
                    `Someone else also changed the ${both.join(' and ')} while you were editing. What you typed is still here. Select Save changes again to use yours, or Cancel to keep theirs.`,
                  )
                  setSaving(false)
                  return
                }
                await save(now)
              }
            } else
              await request('enquiries', token, {
                ...details,
                // Another desk may add the same family between the check above and this save.
                checkTwin: !duplicate,
                grade: Number(details.grade),
                id: key,
                knownParent: parent?.id ?? null,
                contact: {
                  opted: !!field('phone') && form.has('opted'),
                  consent: !!field('phone') && form.has('consent'),
                },
              } satisfies Draft)
            done(entry ? 'Lead updated' : 'Lead added')
          } catch (err) {
            const twin =
              !entry && !duplicate && err instanceof Refused && err.status === 409
                ? await findTwin({
                    student: details.student,
                    phone: contactPhone.parse(details.phone),
                    email: details.email,
                  })
                : null
            if (twin) setDuplicate(twin)
            else setError((err as Error).message)
            setSaving(false)
          }
        }}
      >
        <fieldset disabled={locked || saving}>
          <div className="grid thirds">
            <strong className="full">Guardian contact</strong>
            <small className="full muted">
              Enter an email address, a mobile number or both. Fields marked{' '}
              <span className="required-mark">*</span> are required. You can add the rest later.
            </small>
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
            {!entry && (
              <KnownFamily
                phone={phone}
                student={student}
                token={token}
                chosen={parent}
                choose={chooseParent}
              />
            )}
            <strong className="full">Student</strong>
            <label>
              <Required>Student name</Required>
              <input
                name="student"
                required
                minLength={2}
                maxLength={80}
                value={student}
                onChange={(ev) => setStudent(ev.target.value)}
                placeholder="Full name"
              />
            </label>
            <label>
              <Required>Class</Required>
              <Select
                required
                name="grade"
                placeholder="Select class"
                defaultValue={entry ? String(entry.grade ?? 0) : undefined}
                options={[
                  // Only a lead that arrived without a class can stay without one.
                  ...(entry && !entry.grade ? [{ label: classLabel(null), value: '0' }] : []),
                  ...classOptions,
                ]}
              />
            </label>
            {branches.several && (
              <label>
                Branch
                <Select
                  name="branch"
                  label="Branch"
                  placeholder="Not decided yet"
                  defaultValue={
                    entry
                      ? (entry.branchId ?? undefined)
                      : branches.open.length === 1
                        ? branches.open[0].id
                        : undefined
                  }
                  options={branchOptions(branches.branches, entry?.branchId)}
                />
              </label>
            )}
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
              <Required>Guardian name</Required>
              <input
                ref={guardian}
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
                data-pattern-message="Enter a 10-digit mobile number that starts with 6, 7, 8 or 9."
                name="alternatePhone"
                defaultValue={entry?.profile?.alternatePhone}
              />
            </label>
            <label>
              City
              <input name="city" maxLength={120} defaultValue={entry?.profile?.city} />
            </label>
            <label className="two-thirds">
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
              Campaign
              <input
                name="campaign"
                maxLength={120}
                list="campaign-names"
                defaultValue={entry?.profile?.campaign}
              />
              <datalist id="campaign-names">
                {data.crm.campaigns.map((c) => (
                  <option key={c.id} value={c.name} />
                ))}
              </datalist>
            </label>
            <label>
              Referred by
              <input
                name="referredBy"
                maxLength={120}
                placeholder="Parent, student or staff name"
                defaultValue={entry?.referredBy}
              />
            </label>
            <label>
              <Required>Source</Required>
              <Select
                required
                name="source"
                placeholder="How did they find you?"
                defaultValue={entry?.source}
                options={sources}
              />
            </label>
            <DatePicker
              label="Follow-up date"
              name="followUp"
              today={day()}
              defaultValue={entry?.followUp}
              disabled={!!locked || saving || stage === 'Admitted' || stage === 'Lost'}
            />
            {entry && (
              <label className="full">
                Stage
                <Select
                  name="stage"
                  value={stage}
                  onChange={(v) => setStage(v as Stage)}
                  // Admitted is set by the admission case once the student is created.
                  options={stages.filter((x) => x !== 'Admitted' || entry?.stage === 'Admitted')}
                />
              </label>
            )}
            {entry && stage === 'Lost' && (
              <label className="full">
                <Required>Why was this lead lost?</Required>
                <input
                  name="lostReason"
                  required
                  maxLength={200}
                  placeholder="For example, chose another school"
                  defaultValue={entry.lostReason}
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
        {history.length > 0 && (
          <section className="history">
            <strong>Recent activity</strong>
            {history.slice(0, 3).map((h, i) => (
              <p key={i}>
                <Clock3 size={14} />
                {h.summary}
                <span>
                  {h.actor ?? 'Automatic'} · {pretty(h.created)}
                </span>
              </p>
            ))}
          </section>
        )}
        {duplicate && (
          <div role="alert" className="notice">
            <p>
              Possible duplicate.{' '}
              {duplicate.id ? (
                <a href={'/admissions?lead=' + duplicate.id} target="_blank" rel="noreferrer">
                  {duplicate.student}
                </a>
              ) : (
                duplicate.student
              )}{' '}
              is already a lead ({duplicate.stage}, added{' '}
              {pretty(duplicate.created.slice(0, 10), true)}, with {duplicate.owner}).{' '}
              {!duplicate.id && 'Speak to them first. '} Select Add lead again to add a second lead
              anyway.
            </p>
          </div>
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
          <Button
            type="button"
            variant="secondary"
            onClick={() => close(!!latest)}
            disabled={saving}
          >
            {locked ? 'Close' : 'Cancel'}
          </Button>
          {!locked && (
            <Button disabled={saving}>
              <Check size={16} />
              {saving ? 'Saving…' : entry ? 'Save changes' : 'Add lead'}
            </Button>
          )}
        </footer>
      </Form>
    </Dialog>
  )
}
