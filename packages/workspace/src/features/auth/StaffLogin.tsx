import { useState } from 'react'
import { Button, Select, Form } from '@campus/ui'
import { request } from '@campus/api-client'

export function StaffLogin({
  submit,
  close,
}: {
  submit: (token: string) => void
  close?: () => void
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  return (
    <Form
      onSubmit={async (ev) => {
        ev.preventDefault()
        setBusy(true)
        setError('')
        try {
          const data = Object.fromEntries(new FormData(ev.currentTarget))
          const result = await request<{ token: string }>('login', undefined, data)
          submit(result.token)
        } catch (e) {
          setError((e as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <div className="grid">
        <label className="full">
          School
          <Select
            name="school"
            options={[
              { value: 'maple', label: 'Maple Grove School' },
              { value: 'cedar', label: 'Cedar Heights School' },
            ]}
          />
        </label>
        <label className="full">
          Username
          <input autoComplete="username" required name="login" />
        </label>
        <label className="full">
          Password
          <input type="password" autoComplete="current-password" required name="password" />
        </label>
      </div>
      {error && <div role="alert">{error}</div>}
      <footer>
        {close && (
          <Button type="button" variant="secondary" onClick={close}>
            Cancel
          </Button>
        )}
        <Button disabled={busy}>Sign in</Button>
      </footer>
    </Form>
  )
}
