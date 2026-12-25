'use client'
import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  classTitle,
  documentKinds,
  type AdmissionForm,
  type ApplicationForm,
  type SubmittedApplication,
} from '@campus/contracts'
import { Button, DatePicker, Form, Select, ThemeSelector } from '@campus/ui'
import { request } from '@campus/api-client'
import { Logo } from '@campus/workspace/layouts/Logo'
import { PublicBranchField } from '@campus/workspace/features/branches/Branches'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { day, money } from '@campus/workspace/lib/format'
import './apply.css'

export function PublicFrame({
  title,
  school,
  wide,
  children,
}: {
  title: string
  school?: string
  wide?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="apply">
      <header className="apply-bar">
        <Logo />
        <ThemeSelector />
      </header>
      <main className={'apply-main' + (wide ? ' wide' : '')}>
        <div className="apply-title">
          {school && <p>{school}</p>}
          <h1>{title}</h1>
        </div>
        {children}
      </main>
    </div>
  )
}

export function ApplyPage({ school }: { school: string }) {
  const [form, setForm] = useState<AdmissionForm>()
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<SubmittedApplication>()
  const [saving, setSaving] = useState(false)
  const [documents, setDocuments] = useState<{ key: number; kind: string }[]>([])
  const [id] = useState(() => crypto.randomUUID())
  useEffect(() => {
    request<AdmissionForm>('public/admissions/' + encodeURIComponent(school))
      .then(setForm)
      .catch((err: Error) => setError(err.message))
  }, [school])

  if (!form)
    return (
      <PublicFrame title="Apply for admission">
        {error ? <div role="alert">{error}</div> : <LoadingPanel label="the application form" />}
      </PublicFrame>
    )
  if (saved)
    return (
      <PublicFrame title="Application received" school={form.school}>
        <section className="panel apply-done" aria-live="polite">
          <p>Keep these details. You need both to check progress or answer an offer.</p>
          <dl>
            <dt>Reference</dt>
            <dd>{saved.reference}</dd>
            <dt>Access code</dt>
            <dd>{saved.code}</dd>
          </dl>
          {saved.fee > 0 && (
            <p>
              The application fee is {money(saved.fee)}. The school office will tell you how to pay
              it.
            </p>
          )}
          <Button asChild>
            <a href={`/apply/${school}/status?ref=${encodeURIComponent(saved.reference)}`}>
              Check application status
            </a>
          </Button>
        </section>
      </PublicFrame>
    )
  if (!form.open || !form.grades.length)
    return (
      <PublicFrame title="Apply for admission" school={form.school}>
        <section className="panel apply-done">
          <p>Online applications are closed right now. Please contact the school office.</p>
          <a className="text-action" href={`/apply/${school}/status`}>
            Check an application you already made
          </a>
        </section>
      </PublicFrame>
    )
  return (
    <PublicFrame title={`Apply for admission in ${form.year}`} school={form.school}>
      {form.instructions && <p className="apply-note">{form.instructions}</p>}
      <Form
        className="panel"
        aria-label="Application form"
        onSubmit={async (event) => {
          event.preventDefault()
          if (saving) return
          const data = new FormData(event.currentTarget)
          const text = (name: string) => String(data.get(name) ?? '').trim()
          const body = {
            id,
            student: text('student'),
            birthDate: text('birthDate'),
            grade: Number(text('grade')),
            branch: text('branch') || undefined,
            guardian: text('guardian'),
            relationship: text('relationship'),
            phone: text('phone'),
            email: text('email'),
            address: text('address'),
            previousSchool: text('previousSchool'),
            previousAdmission: text('previousAdmission'),
            documents: documents
              .map((d) => ({
                kind: d.kind as ApplicationForm['documents'][number]['kind'],
                name: text('document-' + d.key),
              }))
              .filter((d) => d.name),
            note: text('note'),
          } satisfies ApplicationForm
          setSaving(true)
          setError('')
          try {
            setSaved(
              await request<SubmittedApplication>(
                'public/admissions/' + encodeURIComponent(school),
                undefined,
                body,
              ),
            )
            window.scrollTo(0, 0)
          } catch (err) {
            setError((err as Error).message)
          } finally {
            setSaving(false)
          }
        }}
      >
        <fieldset disabled={saving}>
          <h2>Child</h2>
          <div className="grid">
            <label className="full">
              Full name
              <input name="student" required minLength={2} maxLength={80} autoComplete="off" />
            </label>
            <DatePicker label="Date of birth" name="birthDate" birth required today={day()} />
            <label>
              Class applying for
              <Select
                name="grade"
                label="Class applying for"
                options={form.grades.map((g) => ({ value: String(g), label: classTitle(g) }))}
              />
            </label>
            <PublicBranchField branches={form.branches} />
            <label>
              Previous school (optional)
              <input name="previousSchool" maxLength={120} />
            </label>
            <label>
              Studied here before? Admission number (optional)
              <input name="previousAdmission" maxLength={20} placeholder="TC-0012" />
            </label>
          </div>
          <h2>Parent or guardian</h2>
          <div className="grid">
            <label>
              Full name
              <input name="guardian" required minLength={2} maxLength={80} autoComplete="name" />
            </label>
            <label>
              Relationship to the child
              <Select
                name="relationship"
                label="Relationship to the child"
                options={['Mother', 'Father', 'Guardian', 'Grandparent', 'Other']}
              />
            </label>
            <label>
              Mobile number
              <input
                name="phone"
                required
                inputMode="numeric"
                autoComplete="tel-national"
                pattern="[6-9][0-9]{9}"
                data-pattern-message="Enter a 10 digit mobile number."
              />
            </label>
            <label>
              Email (optional)
              <input name="email" type="email" maxLength={120} autoComplete="email" />
            </label>
            <label className="full">
              Home address (optional)
              <textarea name="address" rows={2} maxLength={300} autoComplete="street-address" />
            </label>
          </div>
          <h2>Documents</h2>
          <div className="grid">
            <p className="full apply-hint">
              List the documents you will bring to the school. You do not need to upload them.
            </p>
            {documents.map((d) => (
              <div className="full apply-document" key={d.key}>
                <Select
                  label="Document"
                  value={d.kind}
                  options={documentKinds}
                  onChange={(kind) =>
                    setDocuments((all) => all.map((x) => (x.key === d.key ? { ...x, kind } : x)))
                  }
                />
                <input
                  name={'document-' + d.key}
                  aria-label={d.kind + ' details'}
                  maxLength={120}
                  required
                  placeholder="For example, original and one copy"
                />
                <button
                  type="button"
                  className="icon"
                  aria-label={'Remove ' + d.kind}
                  onClick={() => setDocuments((all) => all.filter((x) => x.key !== d.key))}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            {documents.length < 10 && (
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  setDocuments((all) => [
                    ...all,
                    { key: Date.now(), kind: documentKinds[Math.min(all.length, 4)] },
                  ])
                }
              >
                <Plus size={16} /> Add a document
              </Button>
            )}
            <label className="full">
              Anything else the school should know (optional)
              <textarea name="note" rows={3} maxLength={500} />
            </label>
          </div>
        </fieldset>
        {error && <div role="alert">{error}</div>}
        <footer>
          {form.fee > 0 && (
            <span className="apply-fee">Application fee {money(form.fee)}, paid to the school</span>
          )}
          <Button disabled={saving}>{saving ? 'Sending…' : 'Send application'}</Button>
        </footer>
      </Form>
      <p className="apply-foot">
        Already applied?{' '}
        <a className="text-action" href={`/apply/${school}/status`}>
          Check your application
        </a>
      </p>
    </PublicFrame>
  )
}
