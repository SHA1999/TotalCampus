'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, CircleAlert, FileText, Plus, Upload } from 'lucide-react'
import { admissionTypes, type FamilyApplication, type FamilyCase } from '@campus/contracts'
import { Button, Checkbox, DatePicker, Form, Select } from '@campus/ui'
import { DocumentBadge } from '@campus/workspace/features/documents/DocumentBadge'
import { day } from '@campus/workspace/lib/format'

type Draft = Partial<FamilyApplication> & Record<string, unknown>
const merge = (c: FamilyCase): FamilyApplication => {
  const d = { ...c.prefill, ...c.draft } as Draft
  const g = (d.guardians ?? []) as FamilyApplication['guardians']
  return {
    student: {
      name: '',
      birthDate: '',
      gender: 'Prefer not to say',
      identityNumber: '',
      ...(d.student ?? {}),
    },
    guardians: g.length
      ? g
      : [{ name: '', relationship: '', phone: '', email: '', occupation: '' }],
    address: d.address ?? '',
    previousSchool: { name: '', lastGrade: '', board: '', ...(d.previousSchool ?? {}) },
    admissionType: d.admissionType ?? 'New',
    medical: d.medical ?? '',
  }
}

type Requirement = FamilyCase['requirements'][number]
const received = (r: Requirement) =>
  !!r.document && ['Submitted', 'Verified'].includes(r.document.status)
const refused = (r: Requirement) =>
  !!r.document && ['Correction requested', 'Rejected'].includes(r.document.status)
const blank = { name: '', relationship: '', phone: '', email: '', occupation: '' }

// Scrolls to a part of the form and moves the keyboard there too.
function goTo(step: string) {
  const heading = document.getElementById('step-' + step)?.querySelector('h2')
  heading?.focus({ preventScroll: true })
  heading?.closest('section')?.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  })
}

export function OnboardForm({
  c,
  call,
  load,
  setCase,
  run,
  busy,
  error,
  notice,
  setNotice,
}: {
  c: FamilyCase
  call: <T>(path: string, body?: unknown, raw?: Blob) => Promise<T>
  load: () => Promise<void>
  setCase: (c: FamilyCase) => void
  run: (work: () => Promise<void>) => Promise<void>
  busy: boolean
  error: string
  notice: string
  setNotice: (notice: string) => void
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const v = merge(c)
  const [second, setSecond] = useState<'none' | 'saved' | 'new'>(
    v.guardians.length > 1 ? 'saved' : 'none',
  )
  const [consent, setConsent] = useState(false)
  const [complete, setComplete] = useState<Record<string, boolean>>({})
  const [current, setCurrent] = useState('student')
  const [uploading, setUploading] = useState('')
  const [refusal, setRefusal] = useState({ id: '', message: '' })

  const required = c.requirements.filter((r) => r.mandatory)
  const missing = required.filter((r) => !received(r))
  const steps = [
    { id: 'student', name: 'Student', done: complete.student },
    { id: 'guardian', name: 'Guardian', done: complete.guardian },
    { id: 'address', name: 'Address', done: complete.address },
    ...(c.requirements.length
      ? [
          {
            id: 'documents',
            name: 'Documents',
            done: !missing.length && !c.requirements.some(refused),
          },
        ]
      : []),
    { id: 'confirm', name: 'Confirm', done: consent },
  ]
  const number = (id: string) => steps.findIndex((s) => s.id === id) + 1

  // A part is done when every field in it would be accepted.
  const review = useCallback(() => {
    const done = (id: string) =>
      [
        ...(formRef.current?.querySelectorAll<HTMLInputElement>(
          `#step-${id} :is(input, textarea)`,
        ) ?? []),
      ].every((f) => f.validity.valid && (!f.required || !!f.value.trim()))
    setComplete({
      student: done('student'),
      guardian: done('guardian'),
      address: done('address'),
    })
  }, [])
  // Fields that are disabled while something is sent always count as valid, so wait for them.
  useEffect(() => {
    if (!busy) review()
  }, [busy, c, second, review])
  useEffect(() => {
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setCurrent(e.target.id.replace('step-', ''))
      },
      { rootMargin: '-45% 0px -50% 0px' },
    )
    formRef.current?.querySelectorAll('section[id]').forEach((el) => seen.observe(el))
    return () => seen.disconnect()
  }, [])

  // Reads the form as the family filled it so far.
  const read = (): FamilyApplication => {
    const f = new FormData(formRef.current!)
    const t = (name: string) => String(f.get(name) ?? '').trim()
    const guardian = (i: number) => ({
      name: t(`g${i}-name`),
      relationship: t(`g${i}-relationship`),
      phone: t(`g${i}-phone`),
      email: t(`g${i}-email`),
      occupation: t(`g${i}-occupation`),
    })
    const other = guardian(1)
    return {
      student: {
        name: t('name'),
        birthDate: t('birthDate'),
        gender: t('gender') as FamilyApplication['student']['gender'],
        identityNumber: t('identityNumber').toUpperCase(),
      },
      guardians: Object.values(other).some(Boolean) ? [guardian(0), other] : [guardian(0)],
      address: t('address').replace(/\s*\n\s*/g, ', '),
      previousSchool: { name: t('ps-name'), lastGrade: t('ps-grade'), board: t('ps-board') },
      admissionType: t('admissionType') as FamilyApplication['admissionType'],
      medical: t('medical'),
    }
  }
  // The school's automation can move the case while the family types, so take the latest version first.
  const save = async () => {
    const draft = read()
    const fresh = await call<FamilyCase>('case')
    if (!fresh.editable) throw Error('The form has already been sent.')
    const { version } = await call<{ version: number }>('draft', { draft, version: fresh.version })
    setCase({ ...fresh, draft: draft as unknown as Record<string, unknown>, version })
  }
  const upload = (r: Requirement, input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (!file) return
    const expires = r.needsExpiry
      ? String(new FormData(formRef.current!).get('expires-' + r.id) ?? '')
      : ''
    setUploading(r.id)
    setRefusal({ id: '', message: '' })
    void run(async () => {
      const q = new URLSearchParams({ requirement: r.id, name: file.name.slice(-160) })
      if (expires) q.set('expires', expires)
      try {
        await call('documents?' + q.toString(), undefined, file)
      } catch (err) {
        // Said beside the document it is about.
        setRefusal({ id: r.id, message: (err as Error).message })
        return
      }
      await load()
    }).finally(() => {
      setUploading('')
      input.value = ''
    })
  }

  const guardianFields = (i: number, g: FamilyApplication['guardians'][number]) => (
    <div className="grid">
      <label>
        Name
        <input
          name={`g${i}-name`}
          required={!i}
          minLength={2}
          maxLength={80}
          autoComplete={i ? 'off' : 'name'}
          autoFocus={i === 1 && second === 'new'}
          defaultValue={g.name}
        />
      </label>
      <label>
        Relationship
        <input
          name={`g${i}-relationship`}
          required={!i}
          maxLength={40}
          placeholder="Mother, father or guardian"
          defaultValue={g.relationship}
        />
      </label>
      <label>
        Mobile
        <input
          name={`g${i}-phone`}
          required={!i}
          inputMode="tel"
          pattern="[6-9]\d{9}"
          data-pattern-message="Enter a 10 digit mobile number."
          placeholder="10 digits"
          defaultValue={g.phone}
        />
      </label>
      <label>
        Email (optional)
        <input
          name={`g${i}-email`}
          type="email"
          maxLength={120}
          autoComplete={i ? 'off' : 'email'}
          defaultValue={g.email}
        />
      </label>
      <label>
        Occupation (optional)
        <input name={`g${i}-occupation`} maxLength={80} defaultValue={g.occupation} />
      </label>
    </div>
  )
  const heading = (id: string, title: string, hint: string) => (
    <header>
      <span className="onboard-number" aria-hidden="true">
        {number(id)}
      </span>
      <div>
        <h2 tabIndex={-1}>{title}</h2>
        <p>{hint}</p>
      </div>
    </header>
  )

  return (
    <div className="onboard-layout">
      <nav className="onboard-steps" aria-label="Parts of the form">
        <p>
          {steps.filter((s) => s.done).length} of {steps.length} parts done
        </p>
        <ol>
          {steps.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                data-done={!!s.done}
                aria-label={s.done ? `${s.name}, done` : undefined}
                aria-current={current === s.id ? 'step' : undefined}
                onClick={() => goTo(s.id)}
              >
                <span className="onboard-number" aria-hidden="true">
                  {s.done ? <Check size={14} strokeWidth={3} /> : number(s.id)}
                </span>
                {s.name}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <Form
        ref={formRef}
        className="onboard-form"
        aria-label="Admission form"
        onInput={() => {
          // A chosen date reaches its field just after this.
          requestAnimationFrame(review)
          // What was just typed is not saved yet.
          if (notice) setNotice('')
        }}
        onSubmit={(event) => {
          event.preventDefault()
          void run(async () => {
            // A second guardian is optional, but half of one is a mistake to point out.
            const other = read().guardians[1]
            if (other && !(other.name && other.relationship && other.phone))
              throw Error(
                'Add the name, relationship and mobile number of the second guardian, or remove them.',
              )
            await save()
            const fresh = await call<FamilyCase>('case')
            await call('submit', { consent: true, version: fresh.version })
            await load()
          })
        }}
      >
        <fieldset disabled={busy}>
          <section id="step-student" className="panel">
            {heading('student', 'Student', 'Write the name as it is on the birth certificate.')}
            <div className="grid">
              <label>
                Full name
                <input
                  name="name"
                  required
                  minLength={2}
                  maxLength={80}
                  autoComplete="off"
                  defaultValue={v.student.name}
                />
              </label>
              <DatePicker
                label="Date of birth"
                name="birthDate"
                birth
                required
                today={day()}
                defaultValue={v.student.birthDate}
              />
              <label>
                Gender
                <Select
                  name="gender"
                  label="Gender"
                  defaultValue={v.student.gender}
                  options={['Female', 'Male', 'Other', 'Prefer not to say']}
                />
              </label>
              <label>
                Admission type
                <Select
                  name="admissionType"
                  label="Admission type"
                  defaultValue={v.admissionType}
                  options={[...admissionTypes]}
                />
              </label>
              <label>
                Identity number (optional)
                <input
                  name="identityNumber"
                  maxLength={16}
                  pattern="[0-9A-Za-z]{8,16}"
                  data-pattern-message="Use 8 to 16 letters or digits."
                  autoComplete="off"
                  defaultValue={v.student.identityNumber}
                />
                <small>Stored encrypted. Staff see only the last 4 characters.</small>
              </label>
              <label>
                Medical notes or allergies (optional)
                <input name="medical" maxLength={300} defaultValue={v.medical} />
              </label>
            </div>
          </section>

          <section id="step-guardian" className="panel">
            {heading('guardian', 'Guardian', 'The school calls and writes to this person.')}
            {guardianFields(0, v.guardians[0] ?? blank)}
            {second === 'none' ? (
              <div className="onboard-more">
                <Button type="button" variant="secondary" onClick={() => setSecond('new')}>
                  <Plus size={16} /> Add a second guardian
                </Button>
              </div>
            ) : (
              <>
                <div className="onboard-subheading">
                  <h3>Second guardian</h3>
                  <button
                    type="button"
                    className="text-action"
                    aria-label="Remove the second guardian"
                    onClick={() => setSecond('none')}
                  >
                    Remove
                  </button>
                </div>
                {guardianFields(1, (second === 'saved' && v.guardians[1]) || blank)}
              </>
            )}
          </section>

          <section id="step-address" className="panel">
            {heading('address', 'Address and previous school', 'Where the child lives now.')}
            <div className="grid">
              <label className="full">
                Home address
                <textarea
                  name="address"
                  rows={2}
                  required
                  minLength={5}
                  maxLength={300}
                  autoComplete="street-address"
                  placeholder="House, street, area, city and PIN code"
                  defaultValue={v.address}
                />
              </label>
            </div>
            <div className="onboard-subheading">
              <h3>Previous school</h3>
              <small>Leave this empty if it is the child’s first school.</small>
            </div>
            <div className="grid onboard-thirds">
              <label>
                School name (optional)
                <input name="ps-name" maxLength={120} defaultValue={v.previousSchool.name} />
              </label>
              <label>
                Last class (optional)
                <input
                  name="ps-grade"
                  maxLength={20}
                  placeholder="Class 3"
                  defaultValue={v.previousSchool.lastGrade}
                />
              </label>
              <label>
                Board (optional)
                <input
                  name="ps-board"
                  maxLength={40}
                  placeholder="CBSE, ICSE or state"
                  defaultValue={v.previousSchool.board}
                />
              </label>
            </div>
          </section>

          {c.requirements.length > 0 && (
            <section id="step-documents" className="panel">
              {heading(
                'documents',
                'Documents',
                required.length
                  ? `${required.length - missing.length} of ${required.length} required files added. Clear photos or scans are fine.`
                  : 'Clear photos or scans are fine.',
              )}
              <ul className="onboard-documents">
                {c.requirements.map((r) => {
                  const wrong = refused(r) || refusal.id === r.id
                  const Icon = wrong ? CircleAlert : received(r) ? Check : FileText
                  return (
                    <li key={r.id} data-look={wrong ? 'wrong' : received(r) ? 'done' : 'empty'}>
                      <span className="onboard-document-icon" aria-hidden="true">
                        <Icon size={18} />
                      </span>
                      <div className="onboard-document-text">
                        <p>
                          <b>
                            {r.name}
                            {!r.mandatory && ' (optional)'}
                          </b>{' '}
                          <DocumentBadge
                            status={r.document?.status}
                            mandatory={r.mandatory}
                            reader="family"
                            sent={false}
                          />
                        </p>
                        {r.document && (
                          <small className={refused(r) ? 'error-text' : 'onboard-file-name'}>
                            {r.document.name}
                            {r.document.reason && ': ' + r.document.reason}
                          </small>
                        )}
                        <small>
                          {r.description && r.description + ' · '}
                          {r.formats.join(', ').toUpperCase()}, up to{' '}
                          {Math.round(r.maxBytes / 100_000) / 10} MB
                        </small>
                        {refusal.id === r.id && <div role="alert">{refusal.message}</div>}
                      </div>
                      {r.needsExpiry && (
                        <div className="onboard-expiry">
                          <DatePicker
                            label="Expires on"
                            spoken={`${r.name} expires on`}
                            name={'expires-' + r.id}
                            today={day()}
                            defaultValue={r.document?.expiresOn}
                          />
                        </div>
                      )}
                      <label className="onboard-file">
                        <Upload size={15} />
                        {uploading === r.id
                          ? 'Uploading…'
                          : r.document
                            ? 'Replace file'
                            : 'Upload file'}
                        <span className="apply-unseen"> for {r.name}</span>
                        <input
                          type="file"
                          accept={r.formats
                            .map((f) =>
                              f === 'pdf'
                                ? 'application/pdf'
                                : 'image/' + (f === 'jpg' ? 'jpeg' : f),
                            )
                            .join(',')}
                          onChange={(event) => upload(r, event.currentTarget)}
                        />
                      </label>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <section id="step-confirm" className="panel">
            {heading('confirm', 'Confirm', 'Read this before you send the form.')}
            <label className="check onboard-consent" data-checked={consent}>
              <Checkbox
                name="consent"
                required
                checked={consent}
                onCheckedChange={(checked) => setConsent(checked === true)}
              />
              <span>{c.consentText}</span>
            </label>
          </section>
        </fieldset>
        <footer className="panel">
          {error && <div role="alert">{error}</div>}
          <div className="onboard-footer-note" role="status">
            {notice ? (
              <span className="onboard-saved">
                <Check size={16} /> {notice}
              </span>
            ) : missing.length > 0 ? (
              <button type="button" onClick={() => goTo('documents')}>
                Still needed: {missing.map((r) => r.name).join(', ')}
              </button>
            ) : null}
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await save()
                setNotice('Saved. You can come back to this link later.')
              })
            }
          >
            Save and finish later
          </Button>
          <Button disabled={busy || missing.length > 0}>
            {busy && !uploading ? 'Sending…' : 'Send to the school'}
          </Button>
        </footer>
      </Form>
    </div>
  )
}
