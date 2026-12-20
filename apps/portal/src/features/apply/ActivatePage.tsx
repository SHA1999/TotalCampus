'use client'
import { useEffect, useState } from 'react'
import { Button, Form } from '@campus/ui'
import { request } from '@campus/api-client'
import { PublicFrame } from './ApplyPage'
import './apply.css'

// A new student or parent chooses a password once, from the link in the admission confirmation.
export function ActivatePage({ school }: { school: string }) {
  const [token, setToken] = useState('')
  const [login, setLogin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('t') ?? ''
    setToken(t)
    if (!t) setError('Open the activation link from the admission confirmation.')
  }, [])
  return (
    <PublicFrame title="Activate your sign-in">
      {login ? (
        <section className="panel apply-done" aria-live="polite">
          <p>
            The sign-in is ready. Sign in as <b>{login}</b> with the password you chose.
          </p>
          <div className="apply-actions">
            <a className="apply-foot" href="/">
              Go to sign in
            </a>
          </div>
        </section>
      ) : (
        <Form
          className="panel"
          aria-label="Choose a password"
          onSubmit={async (event) => {
            event.preventDefault()
            if (busy || !token) return
            const form = new FormData(event.currentTarget)
            const password = String(form.get('password') ?? '')
            if (password !== String(form.get('again') ?? '')) {
              setError('The two passwords are different.')
              return
            }
            setBusy(true)
            setError('')
            try {
              const done = await request<{ login: string }>(
                'public/activate/' + encodeURIComponent(school),
                undefined,
                { token, password },
              )
              setLogin(done.login)
            } catch (err) {
              setError((err as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          <fieldset disabled={busy || !token}>
            <div className="grid">
              <label>
                New password
                <input
                  name="password"
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                />
              </label>
              <label>
                Type it again
                <input
                  name="again"
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                />
              </label>
            </div>
          </fieldset>
          {error && <div role="alert">{error}</div>}
          <footer>
            <Button disabled={busy || !token}>{busy ? 'Saving…' : 'Activate'}</Button>
          </footer>
        </Form>
      )}
    </PublicFrame>
  )
}
