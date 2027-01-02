'use client'
import { useEffect, useState } from 'react'
import type { DetailsCheck, SignInDetails } from '@campus/contracts'
import { Button, Form } from '@campus/ui'
import { request } from '@campus/api-client'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { Credential } from './Credential'
import { FamilyFrame } from './FamilyFrame'
import { rememberSchool } from './school'
import { useSubmit } from './useSubmit'

// Opened from the message with the sign-in details. The passwords are made now and shown only here.
export function DetailsPage({ school }: { school: string }) {
  const [token, setToken] = useState('')
  const [check, setCheck] = useState<DetailsCheck>()
  const [details, setDetails] = useState<SignInDetails>()
  const [failed, setFailed] = useState('')
  const { busy, error, submit } = useSubmit()
  const base = 'public/family/' + encodeURIComponent(school) + '/details'
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('t') ?? ''
    setToken(t)
    request<DetailsCheck>(base + '/check', undefined, { token: t }).then(setCheck, (err: Error) =>
      setFailed(t ? err.message : 'Open the link from the message the school sent you.'),
    )
  }, [base])

  if (details) {
    const also = [details.phone, details.email].filter(Boolean).join(' or ')
    return (
      <FamilyFrame schoolId={school} title="Your sign-in is ready" school={details.school}>
        <div className="family-fields" aria-live="polite">
          {details.people.some((p) => p.password) && (
            <p>Save these now. They are shown only once. You do not have to change the password.</p>
          )}
          {details.people.map((p) => (
            <section key={p.login} aria-label={'Sign-in for ' + p.name}>
              <h2>
                {p.name} <small>{p.role}</small>
              </h2>
              {p.password ? (
                <Credential login={p.login} password={p.password} />
              ) : (
                <p>
                  Sign in as <b>{p.login}</b> with a one-time code.
                </p>
              )}
            </section>
          ))}
          {also && (
            <small>
              A parent can also sign in with {also}
              {details.code ? ', by password or one-time code.' : ' and the password.'}
            </small>
          )}
        </div>
        <footer>
          <Button asChild>
            <a href={'/family/' + school}>Go to sign in</a>
          </Button>
        </footer>
      </FamilyFrame>
    )
  }
  if (!check)
    return (
      <FamilyFrame schoolId={school} title="Your sign-in details">
        {failed ? (
          <>
            <div role="alert">{failed}</div>
            <p className="family-foot">
              <a href={'/family/' + school}>Go to sign in</a>
              <a href={'/family/' + school + '?forgot'}>Forgot password</a>
            </p>
          </>
        ) : (
          <LoadingPanel />
        )}
      </FamilyFrame>
    )
  return (
    <FamilyFrame schoolId={school} title="Your sign-in details" school={check.school}>
      <Form
        onSubmit={submit(async (field) => {
          const digits = check.digits ? { digits: field('digits') } : {}
          setDetails(await request<SignInDetails>(base, undefined, { token, ...digits }))
          rememberSchool(school)
        })}
      >
        <div className="family-fields">
          <p>
            For {check.people.join(' and ')}. The passwords are shown once, so have a safe place
            ready to save them.
          </p>
          {check.digits && (
            <label>
              Last four digits of your mobile number
              <input
                name="digits"
                required
                autoFocus
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                pattern="\d{4}"
                data-pattern-message="Enter four digits."
              />
              <small>The number you gave the school.</small>
            </label>
          )}
        </div>
        {error && <div role="alert">{error}</div>}
        <footer>
          <Button disabled={busy}>
            {busy ? 'Getting them ready…' : 'Show my sign-in details'}
          </Button>
        </footer>
      </Form>
    </FamilyFrame>
  )
}
