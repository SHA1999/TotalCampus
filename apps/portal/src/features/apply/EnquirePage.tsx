'use client'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { classTitle, type CapturedLead, type CaptureForm } from '@campus/contracts'
import { Button, Form, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { PublicBranchField } from '@campus/workspace/features/branches/Branches'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { PublicFrame } from './ApplyPage'
import './apply.css'

// A short enquiry form a school can link from its website or ads. Each enquiry becomes a CRM lead.
export function EnquirePage({ school }: { school: string }) {
  const params = useSearchParams()
  const [form, setForm] = useState<CaptureForm>()
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [saving, setSaving] = useState(false)
  const [id, setId] = useState(() => crypto.randomUUID())
  // Kept for a second child, so the parent types only what is different.
  const [family, setFamily] = useState({ guardian: '', phone: '', email: '' })
  useEffect(() => {
    request<CaptureForm>('public/enquiries/' + encodeURIComponent(school))
      .then(setForm)
      .catch((err: Error) => setError(err.message))
  }, [school])
  const tag = (name: string) => (params.get(name) ?? '').slice(0, 100)

  if (!form)
    return (
      <PublicFrame title="Admission enquiry">
        {error ? <div role="alert">{error}</div> : <LoadingPanel label="the enquiry form" />}
      </PublicFrame>
    )
  if (sent)
    return (
      <PublicFrame title="Thank you" school={form.school}>
        <section className="panel apply-done" aria-live="polite">
          <p>We have your enquiry. Someone from the admissions team will contact you soon.</p>
          <Button
            variant="secondary"
            onClick={() => {
              setId(crypto.randomUUID())
              setSent(false)
            }}
          >
            Enquire for another child
          </Button>
          {form.applications && (
            <a className="text-action" href={`/apply/${school}`}>
              Ready to apply? Fill in the full application
            </a>
          )}
        </section>
      </PublicFrame>
    )
  if (!form.open)
    return (
      <PublicFrame title="Admission enquiry" school={form.school}>
        <section className="panel apply-done">
          <p>Online enquiries are closed right now. Please contact the school office.</p>
        </section>
      </PublicFrame>
    )
  return (
    <PublicFrame title="Admission enquiry" school={form.school}>
      {form.intro && <p className="apply-note">{form.intro}</p>}
      <Form
        className="panel"
        aria-label="Enquiry form"
        onSubmit={async (event) => {
          event.preventDefault()
          if (saving) return
          const data = new FormData(event.currentTarget)
          const text = (name: string) => String(data.get(name) ?? '').trim()
          const body = {
            id,
            student: text('student'),
            guardian: text('guardian'),
            phone: text('phone'),
            email: text('email'),
            grade: Number(text('grade')),
            branch: text('branch') || undefined,
            note: text('note'),
            campaign: tag('utm_campaign'),
            utmSource: tag('utm_source'),
            utmMedium: tag('utm_medium'),
            website: text('website') as '',
          } satisfies CapturedLead
          setSaving(true)
          setError('')
          try {
            await request('public/enquiries/' + encodeURIComponent(school), undefined, body)
            setFamily({ guardian: body.guardian, phone: body.phone, email: body.email })
            setSent(true)
            window.scrollTo(0, 0)
          } catch (err) {
            setError((err as Error).message)
          } finally {
            setSaving(false)
          }
        }}
      >
        <fieldset disabled={saving}>
          <div className="grid">
            <label>
              Parent or guardian name
              <input
                name="guardian"
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
                defaultValue={family.guardian}
              />
            </label>
            <label>
              Child’s name
              <input name="student" required minLength={2} maxLength={80} autoComplete="off" />
            </label>
            <label>
              Mobile number
              <input
                name="phone"
                required
                inputMode="tel"
                autoComplete="tel-national"
                pattern="(\+?91[ \-]?)?[6-9]([ \-]?[0-9]){9}"
                data-pattern-message="Enter a 10 digit mobile number that starts with 6, 7, 8 or 9."
                defaultValue={family.phone}
              />
            </label>
            <label>
              Email (optional)
              <input
                name="email"
                type="email"
                maxLength={120}
                autoComplete="email"
                defaultValue={family.email}
              />
            </label>
            <label>
              Class
              <Select
                name="grade"
                label="Class"
                options={form.grades.map((g) => ({ value: String(g), label: classTitle(g) }))}
              />
            </label>
            <PublicBranchField branches={form.branches} />
            <label className="apply-trap" aria-hidden="true">
              Website
              <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
            <label className="full">
              Your question (optional)
              <textarea name="note" rows={3} maxLength={500} />
            </label>
          </div>
        </fieldset>
        {error && <div role="alert">{error}</div>}
        <footer>
          <span className="apply-fee">The school uses these details only to reply to you.</span>
          <Button disabled={saving}>{saving ? 'Sending…' : 'Send enquiry'}</Button>
        </footer>
      </Form>
    </PublicFrame>
  )
}
