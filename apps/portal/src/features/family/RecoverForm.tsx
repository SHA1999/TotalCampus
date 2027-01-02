import { useState } from 'react'
import type { CodeSent } from '@campus/contracts'
import { Button, Checkbox, Form } from '@campus/ui'
import { request as send } from '@campus/api-client'
import { Credential } from './Credential'
import { FamilyFrame } from './FamilyFrame'
import { CodeField, WhoField } from './fields'
import { useSubmit } from './useSubmit'

type Recovered = { login: string; password: string | null }

// A forgotten password: a code to the family, then a password made for them or one they choose.
export function RecoverForm({
  school,
  name,
  who: typed,
  done,
}: {
  school: string
  name: string
  who: string
  done: () => void
}) {
  const [who, setWho] = useState(typed)
  const [sent, setSent] = useState<CodeSent>()
  const [own, setOwn] = useState(false)
  const [made, setMade] = useState<Recovered>()
  const { busy, error, submit } = useSubmit()
  const base = 'public/family/' + encodeURIComponent(school) + '/recover'
  if (made)
    return (
      <FamilyFrame schoolId={school} title="Your password is changed" school={name}>
        <div className="family-fields">
          {made.password ? (
            <>
              <p>Keep this password somewhere safe. It is shown only once.</p>
              <Credential login={made.login} password={made.password} />
            </>
          ) : (
            <p>
              Sign in as <b>{made.login}</b>, or with your mobile number or email, and the password
              you chose.
            </p>
          )}
        </div>
        <footer>
          <Button onClick={done}>Go to sign in</Button>
        </footer>
      </FamilyFrame>
    )
  return (
    <FamilyFrame schoolId={school} title="Forgot password" school={name}>
      {sent ? (
        <Form
          key="finish"
          onSubmit={submit(async (field) => {
            const password = own ? { password: field('password') } : {}
            const body = { who, code: field('code'), ...password }
            setMade(await send<Recovered>(base + '/finish', undefined, body))
          })}
        >
          <div className="family-fields">
            <CodeField sent={sent} />
            <label className="check">
              <Checkbox checked={own} onCheckedChange={(on) => setOwn(on === true)} />
              Choose my own password
            </label>
            {own ? (
              <label>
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
            ) : (
              <small>We make a new password and show it on the next screen.</small>
            )}
          </div>
          {error && <div role="alert">{error}</div>}
          <footer>
            <Button type="button" variant="secondary" onClick={() => setSent(undefined)}>
              Back
            </Button>
            <Button disabled={busy}>{busy ? 'Saving…' : 'Change password'}</Button>
          </footer>
        </Form>
      ) : (
        <Form
          key="start"
          onSubmit={submit(async () => {
            setSent(await send<CodeSent>(base, undefined, { who }))
          })}
        >
          <div className="family-fields">
            <WhoField value={who} change={setWho} />
            <small>
              We send a six-digit code to the mobile number or email the school has. A student’s
              code goes to a parent.
            </small>
          </div>
          {error && <div role="alert">{error}</div>}
          <footer>
            <Button type="button" variant="secondary" onClick={done}>
              Back
            </Button>
            <Button disabled={busy}>{busy ? 'Sending…' : 'Send code'}</Button>
          </footer>
        </Form>
      )}
    </FamilyFrame>
  )
}
