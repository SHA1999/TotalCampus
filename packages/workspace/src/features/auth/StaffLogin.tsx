import { useEffect, useState, type FormEvent } from 'react'
import { Button, Select, Form, Tabs } from '@campus/ui'
import { request } from '@campus/api-client'
import type { CodeSent, LocalSchool, School, SignInResult } from '@campus/contracts'
import './auth.css'

type Step = 'password' | 'code' | 'mobile' | 'reset'
const modes = ['Username', 'One-time code'] as const

// Signs in with a password (and a two-step code when it is on), or a parent's or student's one-time code.
export function StaffLogin({
  submit,
  close,
}: {
  submit: (token: string) => void
  close?: () => void
}) {
  const [step, setStep] = useState<Step>('password')
  const [schools, setSchools] = useState<LocalSchool[]>([])
  const [school, setSchool] = useState<School>('maple')
  const [challenge, setChallenge] = useState('')
  const [sent, setSent] = useState<CodeSent & { to: string }>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)

  useEffect(() => {
    request<LocalSchool[]>('demo/schools').then(setSchools, (err: Error) => setError(err.message))
  }, [])
  const go = (next: Step) => {
    setStep(next)
    setSent(undefined)
    setError('')
    setNotice('')
  }
  function handle(work: (data: Record<string, string>) => Promise<void>) {
    return async (ev: FormEvent<HTMLFormElement>) => {
      ev.preventDefault()
      if (busy) return
      setBusy(true)
      setError('')
      try {
        const data = Object.fromEntries(new FormData(ev.currentTarget)) as Record<string, string>
        await work(data)
      } catch (e) {
        setError((e as Error).message)
      } finally {
        setBusy(false)
      }
    }
  }
  const schoolField = (
    <label className="full">
      School
      <Select
        label="School"
        value={school}
        options={schools.map((x) => ({ value: x.id, label: x.name }))}
        onChange={(v) => setSchool(v)}
      />
    </label>
  )
  const footer = (action: string, back?: { label: string; to: Step }) => (
    <footer>
      {back ? (
        <Button type="button" variant="secondary" onClick={() => go(back.to)}>
          {back.label}
        </Button>
      ) : (
        close && (
          <Button type="button" variant="secondary" onClick={close}>
            Cancel
          </Button>
        )
      )}
      <Button disabled={busy}>{busy ? 'Please wait…' : action}</Button>
    </footer>
  )
  const sandbox = sent?.preview && (
    <p className="sign-sandbox" role="status">
      <strong>Sandbox message</strong> {sent.preview}
    </p>
  )
  const feedback = (
    <>
      {notice && (
        <p className="sign-note" role="status">
          {notice}
        </p>
      )}
      {error && <div role="alert">{error}</div>}
    </>
  )

  if (step === 'code')
    return (
      <Form
        key="code"
        onSubmit={handle(async ({ code }) => {
          const result = await request<{ token: string }>('login/code', undefined, {
            challenge,
            code,
          })
          submit(result.token)
        })}
      >
        <div className="grid">
          <p className="full sign-copy">
            Two-step sign-in is on for this account. Enter the six-digit code from your
            authenticator app, or one of your recovery codes.
          </p>
          <label className="full">
            Code
            <input
              name="code"
              required
              autoFocus
              autoComplete="one-time-code"
              maxLength={14}
              pattern="\d{6}|[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{2}"
              data-pattern-message="Enter six digits, or a recovery code such as abcd-efgh-jk."
            />
          </label>
        </div>
        {feedback}
        {footer('Verify and sign in', { label: 'Back', to: 'password' })}
      </Form>
    )

  if (step === 'reset')
    return sent ? (
      <Form
        key="reset-finish"
        onSubmit={handle(async ({ code, password, confirm }) => {
          if (password !== confirm) throw Error('The two passwords do not match.')
          await request('password/reset/finish', undefined, {
            school,
            login: sent.to,
            code,
            password,
          })
          go('password')
          setNotice('Password changed. Sign in with your new password.')
        })}
      >
        <div className="grid">
          <p className="full sign-copy">{sent.message}</p>
          {sandbox}
          <label className="full">
            Reset code
            <input
              name="code"
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              data-pattern-message="Enter the six-digit code."
            />
          </label>
          <label className="full">
            New password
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
        </div>
        {feedback}
        {footer('Set new password', { label: 'Back', to: 'password' })}
      </Form>
    ) : (
      <Form
        key="reset"
        onSubmit={handle(async ({ login }) => {
          const result = await request<CodeSent>('password/reset', undefined, { school, login })
          setSent({ ...result, to: login })
        })}
      >
        <div className="grid">
          <p className="full sign-copy">
            We send a reset code to the recovery mobile on your account. Students and parents:{' '}
            <a href={`/family/${school}?forgot`}>get a new password here</a>.
          </p>
          {schoolField}
          <label className="full">
            Username
            <input autoComplete="username" required name="login" autoFocus />
          </label>
        </div>
        {feedback}
        {footer('Send reset code', { label: 'Back', to: 'password' })}
      </Form>
    )

  const tabs = (
    <Tabs
      values={modes}
      value={step === 'mobile' ? 'One-time code' : 'Username'}
      select={(v) => go(v === 'One-time code' ? 'mobile' : 'password')}
    />
  )

  if (step === 'mobile')
    return sent ? (
      <Form
        key="mobile-finish"
        onSubmit={handle(async ({ code }) => {
          const result = await request<{ token: string }>('login/mobile/verify', undefined, {
            school,
            who: sent.to,
            code,
          })
          submit(result.token)
        })}
      >
        {tabs}
        <div className="grid">
          <p className="full sign-copy">{sent.message}</p>
          {sandbox}
          <label className="full">
            Code
            <input
              name="code"
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              data-pattern-message="Enter the six-digit code."
            />
          </label>
        </div>
        {feedback}
        {footer('Sign in', { label: 'Back', to: 'mobile' })}
      </Form>
    ) : (
      <Form
        key="mobile"
        onSubmit={handle(async ({ who }) => {
          const result = await request<CodeSent>('login/mobile', undefined, { school, who })
          setSent({ ...result, to: who })
        })}
      >
        {tabs}
        <div className="grid">
          {schoolField}
          <label className="full">
            Mobile number, email or Student ID
            <input
              name="who"
              required
              minLength={2}
              maxLength={200}
              autoComplete="username"
              autoCapitalize="none"
            />
          </label>
        </div>
        {feedback}
        {footer('Send code')}
      </Form>
    )

  return (
    <Form
      key="password"
      onSubmit={handle(async ({ login, password }) => {
        const result = await request<SignInResult>('login', undefined, { school, login, password })
        if ('token' in result) submit(result.token)
        else {
          setChallenge(result.challenge)
          go('code')
        }
      })}
    >
      {tabs}
      <div className="grid">
        {schoolField}
        <label className="full">
          Username, mobile number or email
          <input autoComplete="username" required name="login" />
        </label>
        <label className="full">
          Password
          <input type="password" autoComplete="current-password" required name="password" />
        </label>
        <button type="button" className="text-action full sign-link" onClick={() => go('reset')}>
          Forgot password?
        </button>
      </div>
      {feedback}
      {footer('Sign in')}
    </Form>
  )
}
