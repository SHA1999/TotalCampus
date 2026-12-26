'use client'
import { useEffect, useState } from 'react'
import { KeyRound, Smartphone, ShieldCheck, MonitorSmartphone, Copy } from 'lucide-react'
import type { SecurityOverview, TwoStepSetup } from '@campus/contracts'
import { Button, Dialog, Form, useConfirmation } from '@campus/ui'
import { request, signInUrl } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { ActionDialog, useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { SessionTable, when } from './SessionTable'
import './security.css'

const flash = 'tc-security-flash'

export function SecurityPage() {
  const { token, renew } = useWorkspace()
  const { data, error, reload } = useReport<SecurityOverview>('auth/security')
  const [dialog, setDialog] = useState<'password' | 'phone' | 'on' | 'off'>()
  const { setNotice, toast } = useNotice()
  const { ask, confirmation } = useConfirmation()
  // A password change replaces the session, which remounts this page.
  useEffect(() => {
    const message = sessionStorage.getItem(flash)
    if (message) {
      sessionStorage.removeItem(flash)
      setNotice(message)
    }
    const query = new URLSearchParams(window.location.search)
    if (query.has('updated')) {
      setNotice(
        query.get('updated') === '1' ? 'Your sign-in settings were updated' : 'No change made',
      )
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [setNotice])
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="security" />
    )
  const done = (message: string) => {
    setDialog(undefined)
    setNotice(message)
    void reload()
  }
  const keycloak = data.provider === 'keycloak'
  // Keycloak asks for the password and the codes on its own page, then returns here.
  const change = (action: 'password' | 'two-step' | 'two-step-off') =>
    window.location.assign(signInUrl('/access/security', { action }))
  const others = data.sessions.filter((s) => !s.current).length
  return (
    <div className="finance-page security-page">
      <header className="heading">
        <div>
          <h1>Security</h1>
          <p>
            {keycloak
              ? 'Your password, two-step sign-in and where you are signed in.'
              : 'Your password, recovery mobile, two-step sign-in and where you are signed in.'}
          </p>
        </div>
      </header>
      {error && <div role="alert">{error}</div>}
      <div className="security-cards">
        <section className="panel" aria-labelledby="password-title">
          <span className="metric-icon">
            <KeyRound size={18} />
          </span>
          <div>
            <h2 id="password-title">Password</h2>
            <p>
              {data.passwordChanged
                ? 'Changed ' + when(data.passwordChanged)
                : 'Set by a school administrator'}
            </p>
          </div>
          <Button
            variant="secondary"
            onClick={() => (keycloak ? change('password') : setDialog('password'))}
          >
            Change password
          </Button>
        </section>
        {!keycloak && (
          <section className="panel" aria-labelledby="phone-title">
            <span className="metric-icon">
              <Smartphone size={18} />
            </span>
            <div>
              <h2 id="phone-title">Recovery mobile</h2>
              <p>
                {data.recoveryPhone
                  ? 'Reset codes go to ' + data.recoveryPhone
                  : data.family
                    ? 'Codes go to the mobile number or email the school has verified'
                    : 'Not set. Add one so you can reset a forgotten password.'}
              </p>
            </div>
            <Button variant="secondary" onClick={() => setDialog('phone')}>
              {data.recoveryPhone ? 'Change mobile' : 'Add mobile'}
            </Button>
          </section>
        )}
        {!data.family && (
          <section className="panel" aria-labelledby="two-step-title">
            <span className="metric-icon">
              <ShieldCheck size={18} />
            </span>
            <div>
              <h2 id="two-step-title">
                Two-step sign-in{' '}
                <span className={'badge ' + (data.twoStep ? 's4' : 's1')}>
                  {data.twoStep ? 'On' : 'Off'}
                </span>
              </h2>
              <p>
                {data.twoStep
                  ? keycloak
                    ? 'Sign-in asks for a code from your authenticator app'
                    : data.recoveryCodesLeft + ' of 8 recovery codes left'
                  : data.admin
                    ? 'Recommended for administrators. You will need an authenticator app.'
                    : 'Ask for a code from an authenticator app after your password.'}
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() =>
                keycloak
                  ? change(data.twoStep ? 'two-step-off' : 'two-step')
                  : setDialog(data.twoStep ? 'off' : 'on')
              }
            >
              {data.twoStep ? 'Turn off' : 'Turn on'}
            </Button>
          </section>
        )}
      </div>
      <section className="panel" aria-labelledby="sessions-title">
        <div className="finance-heading">
          <div>
            <h2 id="sessions-title">
              <MonitorSmartphone size={17} aria-hidden /> Where you are signed in
            </h2>
            <p>
              {keycloak
                ? 'One sign-in opens every app in this browser.'
                : 'Each browser tab signs in separately.'}{' '}
              Sessions end after two idle hours.
            </p>
          </div>
          <Button
            variant="secondary"
            disabled={!others}
            onClick={async () => {
              if (
                await ask({
                  title: 'Sign out everywhere else?',
                  description: `${others} other session${others === 1 ? '' : 's'} will need to sign in again. This browser stays signed in.`,
                  action: 'Sign out others',
                })
              ) {
                try {
                  await request('auth/sessions/end-others', token, {})
                  done('Other sessions signed out')
                } catch (e) {
                  setNotice((e as Error).message)
                }
              }
            }}
          >
            Sign out other sessions
          </Button>
        </div>
        <SessionTable
          sessions={data.sessions}
          end={async (session) => {
            if (session.current) return
            await request('auth/sessions/' + session.id + '/end', token, {})
            done('Session ended')
          }}
        />
      </section>
      {dialog === 'password' && (
        <ActionDialog
          title="Change password"
          action="Change password"
          close={() => setDialog(undefined)}
          submit={async (form) => {
            const password = String(form.get('password'))
            if (password !== form.get('confirm')) throw Error('The two new passwords do not match.')
            const { token: next } = await request<{ token: string }>('auth/password', token, {
              current: form.get('current'),
              password,
            })
            sessionStorage.setItem(flash, 'Password changed. Other sessions were signed out.')
            await renew(next)
          }}
        >
          <p className="full finance-copy">Changing your password signs you out everywhere else.</p>
          <label className="full">
            Current password
            <input type="password" name="current" required autoComplete="current-password" />
          </label>
          <label className="full">
            New password
            <small>At least 12 characters</small>
            <input
              type="password"
              name="password"
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
            />
          </label>
          <label className="full">
            Repeat new password
            <input
              type="password"
              name="confirm"
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
            />
          </label>
        </ActionDialog>
      )}
      {dialog === 'phone' && (
        <ActionDialog
          title="Recovery mobile"
          action="Save mobile"
          close={() => setDialog(undefined)}
          submit={async (form) => {
            const phone = String(form.get('phone') ?? '').trim()
            await request('auth/recovery-phone', token, { current: form.get('current'), phone })
            done(phone ? 'Recovery mobile saved' : 'Recovery mobile removed')
          }}
        >
          <label className="full">
            Mobile number
            <small>Leave empty to remove it</small>
            <input
              type="tel"
              name="phone"
              inputMode="tel"
              autoComplete="tel-national"
              pattern="(\+?91)?[\s\-]*[6-9]([\s\-]?\d){9}"
              data-pattern-message="Enter a 10-digit Indian mobile number."
            />
          </label>
          <label className="full">
            Current password
            <input type="password" name="current" required autoComplete="current-password" />
          </label>
        </ActionDialog>
      )}
      {dialog === 'off' && (
        <ActionDialog
          title="Turn off two-step sign-in"
          action="Turn off"
          destructive
          close={() => setDialog(undefined)}
          submit={async (form) => {
            await request('auth/two-step/disable', token, { current: form.get('current') })
            done('Two-step sign-in is off')
          }}
        >
          <p className="full finance-copy">
            Your password alone will open your account. Your recovery codes stop working.
          </p>
          <label className="full">
            Current password
            <input type="password" name="current" required autoComplete="current-password" />
          </label>
        </ActionDialog>
      )}
      {dialog === 'on' && (
        <TwoStepDialog
          close={() => setDialog(undefined)}
          done={() => done('Two-step sign-in is on')}
        />
      )}
      {confirmation}
      {toast}
    </div>
  )
}

// Password, then the setup key, then a code from the app, then the recovery codes once.
function TwoStepDialog({ close, done }: { close: () => void; done: () => void }) {
  const { token } = useWorkspace()
  const [setup, setSetup] = useState<TwoStepSetup>()
  const [codes, setCodes] = useState<string[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  async function step(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (codes)
    return (
      <Dialog title="Save your recovery codes" close={done}>
        <div className="grid">
          <p className="full finance-copy">
            Each code signs you in once if you lose your phone. Store them somewhere safe. They are
            not shown again.
          </p>
          <ol className="full recovery-codes" aria-label="Recovery codes">
            {codes.map((c) => (
              <li key={c}>
                <code>{c}</code>
              </li>
            ))}
          </ol>
        </div>
        <footer>
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              await navigator.clipboard?.writeText(codes.join('\n')).catch(() => undefined)
              setCopied(true)
            }}
          >
            <Copy size={15} /> {copied ? 'Copied' : 'Copy codes'}
          </Button>
          <Button type="button" onClick={done}>
            I have saved them
          </Button>
        </footer>
      </Dialog>
    )
  return (
    <Dialog title="Turn on two-step sign-in" close={() => !busy && close()}>
      {!setup ? (
        <Form
          key="password"
          onSubmit={(ev) => {
            ev.preventDefault()
            const current = new FormData(ev.currentTarget).get('current')
            void step(async () =>
              setSetup(await request<TwoStepSetup>('auth/two-step/setup', token, { current })),
            )
          }}
        >
          <div className="grid">
            <p className="full finance-copy">
              You will need an authenticator app on your phone, such as Google Authenticator or
              Microsoft Authenticator.
            </p>
            <label className="full">
              Current password
              <input
                type="password"
                name="current"
                required
                autoComplete="current-password"
                autoFocus
              />
            </label>
          </div>
          {error && <div role="alert">{error}</div>}
          <footer>
            <Button type="button" variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button disabled={busy}>{busy ? 'Please wait…' : 'Continue'}</Button>
          </footer>
        </Form>
      ) : (
        <Form
          key="code"
          onSubmit={(ev) => {
            ev.preventDefault()
            const code = new FormData(ev.currentTarget).get('code')
            void step(async () => {
              const result = await request<{ recoveryCodes: string[] }>(
                'auth/two-step/enable',
                token,
                { code },
              )
              setCodes(result.recoveryCodes)
            })
          }}
        >
          <div className="grid">
            <ol className="full setup-steps">
              <li>
                In the app, add an account and choose to enter a setup key.{' '}
                <a className="text-action" href={setup.uri}>
                  Open in authenticator app
                </a>
              </li>
              <li>
                Enter this key as a time-based code:
                <code className="setup-key" aria-label="Setup key">
                  {setup.secret.match(/.{1,4}/g)?.join(' ')}
                </code>
              </li>
              <li>Type the six-digit code the app shows.</li>
            </ol>
            <label className="full">
              Code from the app
              <input
                name="code"
                required
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                data-pattern-message="Enter the six-digit code from the app."
              />
            </label>
          </div>
          {error && <div role="alert">{error}</div>}
          <footer>
            <Button type="button" variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button disabled={busy}>{busy ? 'Checking…' : 'Turn on'}</Button>
          </footer>
        </Form>
      )}
    </Dialog>
  )
}
