import { useState, type FormEvent } from 'react'
import { request } from '@campus/api-client'
import type { AppSettings, SchoolEntry, SignInResult } from '@campus/contracts'
import { Problem } from '../screens/ui'
import { beginSignIn } from './browserSignIn'
import type { Kept } from './kept'
import { installed } from './server'
import { Welcome } from './Welcome'

export function SignIn({
  school,
  settings,
  notice,
  setNotice,
  save,
  enter,
  change,
}: {
  school: SchoolEntry
  settings: AppSettings
  notice: string
  setNotice: (text: string) => void
  save: (kept: Partial<Kept>) => Promise<void>
  enter: (token: string) => Promise<void>
  change: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  async function attempt(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      await work()
    } catch (err) {
      setNotice((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  // The built-in sign-in of a demo on this computer.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const { login, password } = Object.fromEntries(new FormData(event.currentTarget)) as Record<
      string,
      string
    >
    if (!login.trim() || !password) return setNotice('Enter your username and password.')
    void attempt(async () => {
      const result = await request<SignInResult>('login', undefined, {
        code: school.code,
        login: login.trim(),
        password,
        ...(installed && { app: true }),
      })
      if (!('token' in result))
        throw Error('This demo account uses two-step sign-in. Open it on the website.')
      await enter(result.token)
    })
  }
  return (
    <Welcome title={school.name} sub="Sign in as a parent or a student">
      <section className="m-card">
        <div className="m-school">
          <span className="m-initial" aria-hidden>
            {school.name[0].toUpperCase()}
          </span>
          <span className="m-row-text">
            <strong>{school.name}</strong>
            <small>Code {school.code}</small>
          </span>
          <button className="m-link" onClick={() => void change()}>
            Change
          </button>
        </div>
        {settings.signIn === 'local' ? (
          <form className="m-form" onSubmit={submit} noValidate>
            <label>
              Username
              <input
                name="login"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </label>
            <label>
              Password
              <input name="password" type="password" autoComplete="current-password" />
            </label>
            <Problem>{notice}</Problem>
            <button className="m-button" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        ) : (
          <div className="m-form">
            <p className="m-text">
              Your school’s sign-in page opens in the browser. It brings you back here.
            </p>
            <Problem>{notice}</Problem>
            <button
              className="m-button"
              disabled={busy}
              onClick={() => void attempt(() => beginSignIn(school, save))}
            >
              Sign in
            </button>
          </div>
        )}
      </section>
      <p className="m-note m-aside">
        Forgot your password or have no username? Ask the school office.
      </p>
    </Welcome>
  )
}
