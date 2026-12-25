'use client'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import {
  classTitle,
  admissionTypes,
  onboardingStateLabels,
  type FamilyApplication,
  type FamilyCase,
  type LinkOpened,
} from '@campus/contracts'
import { Button, Form, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { DocumentBadge } from '@campus/workspace/features/documents/DocumentBadge'
import { academicLabel, money, pretty } from '@campus/workspace/lib/format'
import { PublicFrame } from './ApplyPage'
import './apply.css'

type RazorpayWindow = Window & {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void }
}
function loadRazorpay() {
  return new Promise<void>((resolve, reject) => {
    if ((window as RazorpayWindow).Razorpay) return resolve()
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Could not open the payment page. Try again.'))
    document.body.appendChild(script)
  })
}
// While the school works on the case the page checks again every few seconds.
const working = ['Verifying', 'Review', 'CreatingStudent', 'Activating']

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

export function OnboardPage({ school }: { school: string }) {
  const base = 'public/onboarding/' + encodeURIComponent(school)
  const [token, setToken] = useState('')
  const [opened, setOpened] = useState<LinkOpened>()
  const [session, setSession] = useState('')
  const [c, setCase] = useState<FamilyCase>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  const call = useCallback(
    async <T,>(path: string, body?: unknown, raw?: Blob) => {
      const response = await fetch('/api/' + base + '/' + path, {
        method: body === undefined && !raw ? 'GET' : 'POST',
        cache: 'no-store',
        headers: {
          'x-onboarding-session': session,
          ...(raw
            ? { 'Content-Type': 'application/octet-stream' }
            : body !== undefined
              ? { 'Content-Type': 'application/json' }
              : {}),
        },
        body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      })
      const info = await response.json().catch(() => null)
      if (response.status === 401) {
        sessionStorage.removeItem('onboarding:' + school)
        setSession('')
        setCase(undefined)
      }
      if (!response.ok) throw Error(info?.message || 'Something went wrong. Try again.')
      return info as T
    },
    [base, session, school],
  )
  const load = useCallback(async () => {
    if (!session) return
    try {
      setCase(await call<FamilyCase>('case'))
    } catch (err) {
      setError((err as Error).message)
    }
  }, [call, session])

  // Open the link: the token is in the address, the session (2 hours) in this tab only.
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('t') ?? ''
    setToken(t)
    // Staff filling in the form at the office get a session in the address fragment, which
    // never reaches a server. It moves into this tab and leaves the address.
    const office = new URLSearchParams(window.location.hash.slice(1)).get('s')
    if (office) {
      sessionStorage.setItem('onboarding:' + school, office)
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
    const saved = sessionStorage.getItem('onboarding:' + school)
    if (saved) {
      setSession(saved)
      return
    }
    if (!t) {
      setError('Open the link the school sent you.')
      return
    }
    request<LinkOpened>(base + '/open', undefined, { token: t })
      .then((o) => {
        setOpened(o)
        if (o.session) {
          sessionStorage.setItem('onboarding:' + school, o.session)
          setSession(o.session)
        }
      })
      .catch((err: Error) => setError(err.message))
  }, [base, school])
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (!c || !(working.includes(c.state) || (c.state === 'AwaitingPayment' && !c.payment))) return
    const timer = setInterval(() => void load(), 5000)
    return () => clearInterval(timer)
  }, [c, load])

  const run = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await work()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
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
    const second = guardian(1)
    return {
      student: {
        name: t('name'),
        birthDate: t('birthDate'),
        gender: t('gender') as FamilyApplication['student']['gender'],
        identityNumber: t('identityNumber').toUpperCase(),
      },
      guardians: Object.values(second).some(Boolean) ? [guardian(0), second] : [guardian(0)],
      address: t('address'),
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

  if (!session)
    return (
      <PublicFrame title="Complete the admission" school={opened?.school}>
        {opened?.needsCode ? (
          <Form
            className="panel"
            aria-label="Confirm your mobile number"
            onSubmit={(event) => {
              event.preventDefault()
              const code = String(new FormData(event.currentTarget).get('code') ?? '').trim()
              void run(async () => {
                const { session: s } = await request<{ session: string }>(
                  base + '/verify',
                  undefined,
                  { token, code },
                )
                sessionStorage.setItem('onboarding:' + school, s)
                setSession(s)
              })
            }}
          >
            {opened.codeUnavailable ? (
              <p className="apply-note onboard-copy">
                Call the school office for your 6 digit code. It works for 10 minutes. If you can’t
                fill in the form yourself, the office can do it for you.
              </p>
            ) : (
              <p className="apply-note onboard-copy">
                We sent a 6 digit code to the mobile number ending {opened.maskedPhone.slice(-4)}.
                Enter it to open the form.
                {opened.preview && ` Demo code: ${opened.preview}.`}
              </p>
            )}
            <fieldset disabled={busy}>
              <div className="grid">
                <label>
                  Code
                  <input
                    name="code"
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\d{6}"
                    data-pattern-message="Enter the 6 digit code."
                  />
                </label>
              </div>
            </fieldset>
            {error && <div role="alert">{error}</div>}
            <footer>
              <Button disabled={busy}>{busy ? 'Checking…' : 'Open the form'}</Button>
            </footer>
          </Form>
        ) : error ? (
          <div role="alert">{error}</div>
        ) : (
          <p className="apply-note">Opening your link…</p>
        )}
      </PublicFrame>
    )
  if (!c)
    return (
      <PublicFrame title="Complete the admission">
        {error ? <div role="alert">{error}</div> : <p className="apply-note">Loading…</p>}
      </PublicFrame>
    )

  const v = merge(c)
  const missing = c.requirements.filter(
    (r) => r.mandatory && (!r.document || !['Submitted', 'Verified'].includes(r.document.status)),
  )
  return (
    <PublicFrame title={`Admission of ${c.student}`} school={c.school}>
      <section className="panel apply-done" aria-live="polite">
        <p className="apply-status">
          <strong>
            {c.state === 'Invited'
              ? 'To fill in'
              : c.state === 'Review'
                ? 'With the school'
                : onboardingStateLabels[c.state]}
          </strong>{' '}
          · {c.message}
        </p>
        <dl>
          <dt>Reference</dt>
          <dd>{c.reference}</dd>
          <dt>Class</dt>
          <dd>
            {classTitle(c.grade)}, {academicLabel(c.year)}
          </dd>
        </dl>
      </section>

      {c.editable && (
        <Form
          ref={formRef}
          className="panel"
          aria-label="Admission form"
          onSubmit={(event) => {
            event.preventDefault()
            void run(async () => {
              // A second guardian is optional, but half of one is a mistake to point out.
              const second = read().guardians[1]
              if (second && !(second.name && second.relationship && second.phone))
                throw Error(
                  'Add the name, relationship and mobile number of the second guardian, or clear that section.',
                )
              await save()
              const fresh = await call<FamilyCase>('case')
              await call('submit', { consent: true, version: fresh.version })
              await load()
            })
          }}
        >
          <fieldset disabled={busy}>
            <h2>Student</h2>
            <div className="grid">
              <label>
                Full name
                <input
                  name="name"
                  required
                  minLength={2}
                  maxLength={80}
                  defaultValue={v.student.name}
                />
              </label>
              <label>
                Date of birth
                <input name="birthDate" type="date" required defaultValue={v.student.birthDate} />
              </label>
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
                Admission type
                <Select
                  name="admissionType"
                  label="Admission type"
                  defaultValue={v.admissionType}
                  options={[...admissionTypes]}
                />
              </label>
              <label className="full">
                Medical notes or allergies (optional)
                <input name="medical" maxLength={300} defaultValue={v.medical} />
              </label>
            </div>
            {[0, 1].map((i) => {
              const g = v.guardians[i] ?? {
                name: '',
                relationship: '',
                phone: '',
                email: '',
                occupation: '',
              }
              return (
                <div key={i}>
                  <h2>{i ? 'Second guardian (optional)' : 'Guardian'}</h2>
                  <div className="grid">
                    <label>
                      Name
                      <input
                        name={`g${i}-name`}
                        required={!i}
                        minLength={2}
                        maxLength={80}
                        defaultValue={g.name}
                      />
                    </label>
                    <label>
                      Relationship
                      <input
                        name={`g${i}-relationship`}
                        required={!i}
                        maxLength={40}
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
                        defaultValue={g.phone}
                      />
                    </label>
                    <label>
                      Email (optional)
                      <input
                        name={`g${i}-email`}
                        type="email"
                        maxLength={120}
                        defaultValue={g.email}
                      />
                    </label>
                    <label>
                      Occupation (optional)
                      <input name={`g${i}-occupation`} maxLength={80} defaultValue={g.occupation} />
                    </label>
                  </div>
                </div>
              )
            })}
            <h2>Address and previous school</h2>
            <div className="grid">
              <label className="full">
                Home address
                <input
                  name="address"
                  required
                  minLength={5}
                  maxLength={300}
                  defaultValue={v.address}
                />
              </label>
              <label>
                Previous school (optional)
                <input name="ps-name" maxLength={120} defaultValue={v.previousSchool.name} />
              </label>
              <label>
                Last class there
                <input name="ps-grade" maxLength={20} defaultValue={v.previousSchool.lastGrade} />
              </label>
              <label>
                Board
                <input name="ps-board" maxLength={40} defaultValue={v.previousSchool.board} />
              </label>
            </div>
            {c.requirements.length > 0 && <h2>Documents</h2>}
            <div className="onboard-documents">
              {c.requirements.map((r) => (
                <div key={r.id} className="onboard-document">
                  <span>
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
                    <small>
                      {r.description && r.description + ' · '}
                      {r.formats.join(', ').toUpperCase()}, up to{' '}
                      {Math.round(r.maxBytes / 100_000) / 10} MB
                    </small>
                    {r.document && (
                      <small
                        className={
                          r.document.status === 'Correction requested' ||
                          r.document.status === 'Rejected'
                            ? 'error-text'
                            : ''
                        }
                      >
                        {r.document.name}
                        {r.document.reason && ': ' + r.document.reason}
                      </small>
                    )}
                  </span>
                  {r.needsExpiry && (
                    <label>
                      Expires on
                      <input
                        type="date"
                        name={'expires-' + r.id}
                        defaultValue={r.document?.expiresOn ?? ''}
                      />
                    </label>
                  )}
                  <label className="onboard-file">
                    {r.document ? 'Replace file' : 'Upload file'}
                    <input
                      type="file"
                      accept={r.formats
                        .map((f) =>
                          f === 'pdf' ? 'application/pdf' : 'image/' + (f === 'jpg' ? 'jpeg' : f),
                        )
                        .join(',')}
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0]
                        const input = event.currentTarget
                        if (!file) return
                        const expires = r.needsExpiry
                          ? String(new FormData(formRef.current!).get('expires-' + r.id) ?? '')
                          : ''
                        void run(async () => {
                          const q = new URLSearchParams({
                            requirement: r.id,
                            name: file.name.slice(-160),
                          })
                          if (expires) q.set('expires', expires)
                          await call('documents?' + q.toString(), undefined, file)
                          setNotice(`${r.name} uploaded`)
                          await load()
                        }).finally(() => {
                          input.value = ''
                        })
                      }}
                    />
                  </label>
                </div>
              ))}
            </div>
            <div className="grid">
              <label className="full onboard-consent">
                <input type="checkbox" name="consent" required /> <span>{c.consentText}</span>
              </label>
            </div>
          </fieldset>
          {notice && (
            <p role="status" className="apply-note onboard-copy">
              {notice}
            </p>
          )}
          {error && <div role="alert">{error}</div>}
          <footer>
            {missing.length > 0 && (
              <span className="apply-fee">
                Still needed: {missing.map((r) => r.name).join(', ')}
              </span>
            )}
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
              {busy ? 'Sending…' : 'Send to the school'}
            </Button>
          </footer>
        </Form>
      )}

      {['Verifying', 'Review', 'AwaitingPayment'].includes(c.state) &&
        c.requirements.length > 0 && (
          <section className="panel apply-done" aria-label="Your documents">
            <h2>Your documents</h2>
            <dl>
              {c.requirements.map((r) => (
                <Fragment key={r.id}>
                  <dt>
                    {r.name}
                    {!r.mandatory && ' (optional)'}
                  </dt>
                  <dd>
                    <DocumentBadge
                      status={r.document?.status}
                      mandatory={r.mandatory}
                      reader="family"
                    />
                  </dd>
                </Fragment>
              ))}
            </dl>
          </section>
        )}

      {c.state === 'AwaitingPayment' && (
        <section className="panel apply-done" aria-label="Admission fee">
          <h2>Admission fee</h2>
          {c.fee.quote && (
            <dl>
              {c.fee.quote.lines.map((l) => (
                <Fragment key={l.name}>
                  <dt>{l.name}</dt>
                  <dd>{money(l.amount)}</dd>
                </Fragment>
              ))}
              {c.fee.concession > 0 && (
                <>
                  <dt>Concession</dt>
                  <dd>−{money(c.fee.concession)}</dd>
                </>
              )}
              <dt>To pay</dt>
              <dd>{money(c.fee.net ?? 0)}</dd>
            </dl>
          )}
          {error && <div role="alert">{error}</div>}
          {c.payment ? (
            <div className="apply-actions">
              {c.payment.gateway === 'Sandbox' ? (
                <>
                  <p className="apply-note">
                    This school uses the payment sandbox. No money moves. The school confirms the
                    payment from the gateway, not from this page.
                  </p>
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await call('sandbox-pay', { outcome: 'success' })
                        await load()
                      })
                    }
                  >
                    Pay {money(c.payment.amount)} (test)
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await call('sandbox-pay', { outcome: 'failure' })
                        await load()
                      })
                    }
                  >
                    Simulate a failed payment
                  </Button>
                </>
              ) : (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const p = c.payment!
                      await loadRazorpay()
                      const Razorpay = (window as RazorpayWindow).Razorpay!
                      new Razorpay({
                        key: p.keyId,
                        order_id: p.gatewayOrder,
                        amount: p.amount,
                        currency: 'INR',
                        name: c.school,
                        description: 'Admission fee ' + c.reference,
                        // The gateway tells the school directly. This page only waits for that.
                        handler: () => {
                          setNotice('Payment sent. Waiting for the bank to confirm…')
                          void load()
                        },
                      }).open()
                    })
                  }
                >
                  Pay {money(c.payment.amount)}
                </Button>
              )}
            </div>
          ) : (
            <p className="apply-note">Preparing your payment link…</p>
          )}
          {notice && (
            <p role="status" className="apply-note">
              {notice}
            </p>
          )}
        </section>
      )}

      {c.result && (
        <section className="panel apply-done" aria-label="Admission confirmed">
          <h2>Welcome to {c.school}</h2>
          <dl>
            <dt>Student ID</dt>
            <dd>{c.result.studentNumber}</dd>
            <dt>Admission number</dt>
            <dd>{c.result.admissionNo}</dd>
            {c.fee.paid && (
              <>
                <dt>Fee</dt>
                <dd>Paid. The receipt is in the parent portal.</dd>
              </>
            )}
          </dl>
          <p className="apply-note">{c.result.parentSignIn}</p>
          {c.result.idCard && (
            <figure className="onboard-id" aria-label="Digital ID card">
              <b>{c.result.idCard.school}</b>
              <strong>{c.result.idCard.name}</strong>
              <span>
                {c.result.idCard.studentNumber} · {c.result.idCard.grade} ·{' '}
                {academicLabel(c.result.idCard.year)}
              </span>
              <small>Issued {pretty(c.result.idCard.issued, true)}</small>
            </figure>
          )}
          <div className="apply-actions">
            <Button variant="secondary" onClick={() => window.print()}>
              Print
            </Button>
            <a className="apply-foot" href="/">
              Go to sign in
            </a>
          </div>
        </section>
      )}
      {!c.editable && c.state !== 'AwaitingPayment' && error && <div role="alert">{error}</div>}
    </PublicFrame>
  )
}
