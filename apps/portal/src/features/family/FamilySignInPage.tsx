'use client'
import { useEffect, useState } from 'react'
import { KeyRound } from 'lucide-react'
import type { CodeSent, FamilyWays } from '@campus/contracts'
import { Button, Form, Tabs } from '@campus/ui'
import { request as send } from '@campus/api-client'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { FamilyFrame, staffLink } from './FamilyFrame'
import { CodeField, WhoField } from './fields'
import { RecoverForm } from './RecoverForm'
import { rememberSchool } from './school'
import { useSubmit } from './useSubmit'

const tabs = ['Password', 'One-time code'] as const

// Where students and parents sign in. Keycloak opens this page and gets the answer back.
export function FamilySignInPage({ school }: { school: string }) {
  const [ways, setWays] = useState<FamilyWays>()
  const [request, setRequest] = useState('')
  const [tab, setTab] = useState<string>('Password')
  const [who, setWho] = useState('')
  const [sent, setSent] = useState<CodeSent>()
  const [recovering, setRecovering] = useState(false)
  const [failed, setFailed] = useState('')
  const { busy, error, setError, submit } = useSubmit()
  const base = 'public/family/' + encodeURIComponent(school)
  useEffect(() => {
    const query = new URLSearchParams(window.location.search)
    const asked = query.get('request') ?? ''
    setRequest(asked)
    send<FamilyWays>(base).then(
      (found) => {
        rememberSchool(school)
        // A link from the school has no sign-in in progress yet, except to recover a password.
        if (!asked && !query.has('forgot')) {
          window.location.replace(
            found.keycloak
              ? '/api/auth/oidc/login?' + new URLSearchParams({ family: school, return: '/' })
              : '/',
          )
          return
        }
        setWays(found)
        setTab(found.password ? 'Password' : 'One-time code')
        setRecovering(query.has('forgot') && found.password)
      },
      (err: Error) => setFailed(err.message),
    )
  }, [school, base])
  const finish = (next: string) => window.location.assign(next)

  if (!ways)
    return (
      <FamilyFrame schoolId={school} title="Sign in">
        {failed ? (
          <>
            <div role="alert">{failed}</div>
            <p className="family-foot">
              <a href="/family?change">Choose the school again</a>
            </p>
          </>
        ) : (
          <LoadingPanel />
        )}
      </FamilyFrame>
    )
  if (recovering)
    return (
      <RecoverForm
        {...{ school, who }}
        name={ways.school}
        done={() => {
          setRecovering(false)
          if (!request) window.location.assign('/family/' + school)
        }}
      />
    )
  const change = (next: string) => {
    setTab(next)
    setSent(undefined)
    setError('')
  }
  return (
    <FamilyFrame schoolId={school} title="Sign in" school={ways.school}>
      {ways.password && ways.code && <Tabs values={tabs} value={tab} select={change} />}
      {tab === 'Password' ? (
        <Form
          key="password"
          onSubmit={submit(async (field) => {
            const body = { request, who, password: field('password') }
            finish((await send<{ next: string }>(base + '/password', undefined, body)).next)
          })}
        >
          <div className="family-fields">
            <WhoField value={who} change={setWho} />
            <label>
              Password
              <input
                type="password"
                name="password"
                required
                maxLength={128}
                autoComplete="current-password"
              />
            </label>
            <button type="button" className="text-action" onClick={() => setRecovering(true)}>
              Forgot password?
            </button>
          </div>
          {error && <div role="alert">{error}</div>}
          <footer>
            <Button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
          </footer>
        </Form>
      ) : sent ? (
        <Form
          key="verify"
          onSubmit={submit(async (field) => {
            const body = { request, who, code: field('code') }
            finish((await send<{ next: string }>(base + '/verify', undefined, body)).next)
          })}
        >
          <div className="family-fields">
            <CodeField sent={sent} />
            <button type="button" className="text-action" onClick={() => setSent(undefined)}>
              Send another code
            </button>
          </div>
          {error && <div role="alert">{error}</div>}
          <footer>
            <Button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
          </footer>
        </Form>
      ) : (
        <Form
          key="code"
          onSubmit={submit(async () => {
            setSent(await send<CodeSent>(base + '/code', undefined, { who }))
          })}
        >
          <div className="family-fields">
            <WhoField value={who} change={setWho} />
            <small>
              We send a six-digit code by SMS or email. A student’s code goes to a parent.
            </small>
          </div>
          {error && <div role="alert">{error}</div>}
          <footer>
            <Button disabled={busy}>{busy ? 'Sending…' : 'Send code'}</Button>
          </footer>
        </Form>
      )}
      <p className="family-foot">
        <a href={staffLink(request)}>
          <KeyRound size={14} aria-hidden /> I work at the school
        </a>
        <a href={'/family?change&' + new URLSearchParams({ request })}>Another school</a>
      </p>
    </FamilyFrame>
  )
}
