'use client'
import { Fragment, useCallback, useEffect, useState } from 'react'
import {
  classTitle,
  onboardingStateLabels,
  type FamilyCase,
  type LinkOpened,
} from '@campus/contracts'
import { Button, Form, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { DocumentBadge } from '@campus/workspace/features/documents/DocumentBadge'
import { academicLabel, money, pretty } from '@campus/workspace/lib/format'
import { useFollow } from '@campus/workspace/lib/useFollow'
import { PublicFrame } from './ApplyPage'
import { OnboardForm } from './OnboardForm'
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
// The steps that finish by themselves within a second or two.
const working = ['Verifying', 'CreatingStudent', 'Activating']

export function OnboardPage({ school }: { school: string }) {
  const base = 'public/onboarding/' + encodeURIComponent(school)
  const [token, setToken] = useState('')
  const [opened, setOpened] = useState<LinkOpened>()
  const [session, setSession] = useState('')
  const [c, setCase] = useState<FamilyCase>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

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
        // The form is gone by now, so the page says why.
        setError(info?.message || 'Open the link the school sent you again.')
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
  // The gateway took the payment and the school has not heard from it yet.
  const [sent, setSent] = useState(false)
  const paying = c?.state === 'AwaitingPayment' && (sent || c.fee.paid)
  useFollow(
    !!c && (working.includes(c.state) || paying || (c.state === 'AwaitingPayment' && !c.payment)),
    load,
    c?.state === 'Review' ? 10_000 : undefined,
  )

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
  if (!session)
    return (
      <PublicFrame title="Complete the admission" school={opened?.school}>
        {opened?.needsCode ? (
          <Form
            className="panel"
            aria-label={opened.maskedEmail ? 'Confirm your email' : 'Confirm your mobile number'}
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
                We sent a 6 digit code to{' '}
                {opened.maskedEmail
                  ? `your email ${opened.maskedEmail}`
                  : `the mobile number ending ${opened.maskedPhone.slice(-4)}`}
                . Enter it to open the form.
                {opened.maskedEmail && ' If you can’t find it, look in your spam folder.'}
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

  return (
    <PublicFrame title={`Admission of ${c.student}`} school={c.school} wide={c.editable}>
      <section className="panel onboard-status" aria-live="polite">
        <p>
          <strong>
            {c.state === 'Invited'
              ? 'To fill in'
              : c.state === 'Review'
                ? 'With the school'
                : onboardingStateLabels[c.state]}
          </strong>{' '}
          {c.message}
        </p>
        <dl>
          <div>
            <dt>Class</dt>
            <dd>
              {classTitle(c.grade)}, {academicLabel(c.year)}
            </dd>
          </div>
          <div>
            <dt>Reference</dt>
            <dd>{c.reference}</dd>
          </div>
        </dl>
      </section>

      {c.editable && (
        <OnboardForm
          c={c}
          call={call}
          load={load}
          setCase={setCase}
          run={run}
          busy={busy}
          error={error}
          notice={notice}
          setNotice={setNotice}
        />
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
          {paying ? (
            <p className="apply-note">
              <Working live>
                Payment sent. Waiting for the bank to confirm. This page updates by itself, so
                please don’t pay again.
              </Working>
            </p>
          ) : c.payment ? (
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
                        setSent(true)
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
                          setSent(true)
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
            <p className="apply-note">
              <Working live>Preparing your payment link…</Working>
            </p>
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
