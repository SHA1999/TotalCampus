'use client'
import { useEffect, useState } from 'react'
import { classTitle, type AdmissionForm, type ApplicationProgress } from '@campus/contracts'
import { Button, Form, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { money, pretty } from '@campus/workspace/lib/format'
import { PublicFrame } from './ApplyPage'
import './apply.css'

const explain: Record<ApplicationProgress['status'], string> = {
  Submitted: 'The school has your application and will contact you about the next step.',
  Interview: 'An interview or test is booked. Details are below.',
  Waitlisted: 'Your child is on the waitlist. The school will contact you if a place opens.',
  Offered: 'The school has offered a place. Please accept or decline before the date below.',
  Accepted: 'You accepted the offer. The school office will complete the admission.',
  Admitted: 'Your child is admitted. Welcome to the school.',
  Declined: 'You declined the offer.',
  Rejected: 'The school could not offer a place this time.',
  Withdrawn: 'This application was withdrawn.',
}

export function StatusPage({ school }: { school: string }) {
  const [name, setName] = useState('')
  const [lookup, setLookup] = useState<{ reference: string; code: string }>()
  const [progress, setProgress] = useState<ApplicationProgress>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [reference, setReference] = useState('')
  const { ask, confirmation } = useConfirmation()
  useEffect(() => {
    setReference(new URLSearchParams(window.location.search).get('ref') ?? '')
    request<AdmissionForm>('public/admissions/' + encodeURIComponent(school))
      .then((f) => setName(f.school))
      .catch((err: Error) => setError(err.message))
  }, [school])
  const path = 'public/admissions/' + encodeURIComponent(school)

  async function answer(value: 'Accepted' | 'Declined' | 'Withdrawn') {
    if (!lookup || busy) return
    if (
      value !== 'Accepted' &&
      !(await ask(
        value === 'Declined'
          ? {
              title: 'Decline this offer?',
              description: 'The place goes to another family. This cannot be undone.',
              action: 'Decline the offer',
              destructive: true,
            }
          : {
              title: 'Withdraw this application?',
              description: 'The school stops considering it. This cannot be undone.',
              action: 'Withdraw',
              destructive: true,
            },
      ))
    )
      return
    setBusy(true)
    setError('')
    try {
      setProgress(
        await request<ApplicationProgress>(path + '/answer', undefined, {
          ...lookup,
          answer: value,
        }),
      )
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <PublicFrame title="Application status" school={name}>
      {!progress ? (
        <Form
          className="panel"
          aria-label="Find your application"
          onSubmit={async (event) => {
            event.preventDefault()
            if (busy) return
            const data = new FormData(event.currentTarget)
            const q = {
              reference: String(data.get('reference') ?? '')
                .trim()
                .toUpperCase(),
              code: String(data.get('code') ?? '')
                .trim()
                .toUpperCase(),
            }
            setBusy(true)
            setError('')
            try {
              setProgress(await request<ApplicationProgress>(path + '/status', undefined, q))
              setLookup(q)
            } catch (err) {
              setError((err as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          <fieldset disabled={busy}>
            <div className="grid">
              <label>
                Reference
                <input
                  name="reference"
                  required
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="APP-2027-12"
                  pattern="[Aa][Pp][Pp]-20\d\d-\d{1,6}"
                  data-pattern-message="Enter the reference, for example APP-2027-12."
                  autoComplete="off"
                />
              </label>
              <label>
                Access code
                <input
                  name="code"
                  required
                  pattern="[A-Za-z0-9]{8}"
                  data-pattern-message="Enter the 8 character access code."
                  autoComplete="off"
                  autoCapitalize="characters"
                />
              </label>
            </div>
          </fieldset>
          {error && <div role="alert">{error}</div>}
          <footer>
            <Button disabled={busy}>{busy ? 'Checking…' : 'Check status'}</Button>
          </footer>
        </Form>
      ) : (
        <section className="panel apply-done" aria-live="polite">
          <h2>
            {progress.student}, {classTitle(progress.grade)}
          </h2>
          <p className="apply-status">
            <strong>{progress.status}</strong> · {explain[progress.status]}
          </p>
          <dl>
            <dt>Reference</dt>
            <dd>{progress.reference}</dd>
            {progress.feeStatus !== 'Not required' && (
              <>
                <dt>Application fee</dt>
                <dd>
                  {progress.feeStatus === 'Due' ? `${money(progress.fee)} due` : progress.feeStatus}
                </dd>
              </>
            )}
            {progress.slot && (
              <>
                <dt>{progress.slot.kind}</dt>
                <dd>
                  {new Date(progress.slot.starts).toLocaleString('en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'Asia/Kolkata',
                  })}
                  , {progress.slot.place}
                </dd>
              </>
            )}
            {progress.waitlist && (
              <>
                <dt>Waitlist position</dt>
                <dd>{progress.waitlist}</dd>
              </>
            )}
            {progress.offerExpires && progress.status === 'Offered' && (
              <>
                <dt>Answer by</dt>
                <dd>{pretty(progress.offerExpires, true)}</dd>
              </>
            )}
          </dl>
          {error && <div role="alert">{error}</div>}
          <div className="apply-actions">
            {progress.status === 'Offered' && (
              <>
                <Button disabled={busy} onClick={() => void answer('Accepted')}>
                  Accept the place
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => void answer('Declined')}>
                  Decline
                </Button>
              </>
            )}
            {['Submitted', 'Interview', 'Waitlisted', 'Accepted'].includes(progress.status) && (
              <Button variant="secondary" disabled={busy} onClick={() => void answer('Withdrawn')}>
                Withdraw application
              </Button>
            )}
            <button
              className="text-action"
              onClick={() => {
                setProgress(undefined)
                setLookup(undefined)
                setError('')
              }}
            >
              Check another application
            </button>
          </div>
        </section>
      )}
      {confirmation}
    </PublicFrame>
  )
}
