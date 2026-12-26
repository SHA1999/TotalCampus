'use client'
import { useEffect, useState } from 'react'
import { classTitle, yearTitle, type EnquiryLink } from '@campus/contracts'
import { Button, Form, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { PublicFrame } from './ApplyPage'
import './apply.css'

// The form is on this website, whichever address the family opened.
const formOf = (url: string) => {
  const { pathname, search, hash } = new URL(url)
  return pathname + search + hash
}

// Opened from the button in the school's reply. It asks only what the school does not know yet and
// goes on to the admission form.
export function StartPage({ school }: { school: string }) {
  const base = 'public/enquiry/' + encodeURIComponent(school)
  const [token, setToken] = useState('')
  const [link, setLink] = useState<EnquiryLink>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('t') ?? ''
    setToken(t)
    if (!t) {
      setError('Open the link in the email from the school.')
      return
    }
    request<EnquiryLink>(base + '/open', undefined, { token: t })
      .then((found) => {
        // The form was started earlier, so the link leads back to it.
        if (found.form) window.location.replace(formOf(found.form))
        else setLink(found)
      })
      .catch((err: Error) => setError(err.message))
  }, [base])

  if (!link)
    return (
      <PublicFrame title="Start the application">
        {error ? <div role="alert">{error}</div> : <LoadingPanel />}
      </PublicFrame>
    )
  const submit = async (form: FormData) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const { form: next } = await request<{ form: string }>(base + '/start', undefined, {
        token,
        student: String(form.get('student') ?? ''),
        phone: link.phoneEnd ? undefined : String(form.get('phone') ?? ''),
      })
      window.location.assign(formOf(next))
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  return (
    <PublicFrame
      title={`Apply for ${classTitle(link.grade)}, ${yearTitle(link.year)}`}
      school={link.school}
    >
      <Form
        className="panel"
        aria-label="Start the application"
        onSubmit={(event) => {
          event.preventDefault()
          void submit(new FormData(event.currentTarget))
        }}
      >
        <div className="grid">
          <p className="full apply-note">
            Dear {link.guardian}, tell us your child’s name
            {link.phoneEnd ? '' : ' and your mobile number'} to open the admission form. You add the
            other details and the documents there.
          </p>
          <label>
            Child’s name
            <input
              name="student"
              required
              minLength={2}
              maxLength={80}
              autoComplete="off"
              defaultValue={link.student}
            />
          </label>
          {!link.phoneEnd && (
            <label>
              Your mobile number
              <input
                name="phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                required
                pattern="[6-9][0-9]{9}"
                maxLength={10}
                data-pattern-message="Enter a 10 digit mobile number."
              />
            </label>
          )}
          {link.phoneEnd && (
            <p className="full apply-hint">
              The school has your mobile number ending in {link.phoneEnd}. To change it, reply to
              the email.
            </p>
          )}
          {link.quotation && (
            <p className="full apply-hint">
              Your fee quotation {link.quotation} stays with this application.
            </p>
          )}
        </div>
        {error && <div role="alert">{error}</div>}
        <footer>
          <Button disabled={busy}>{busy ? <Working>Opening…</Working> : 'Continue'}</Button>
        </footer>
      </Form>
    </PublicFrame>
  )
}
