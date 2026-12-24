'use client'
import { useState } from 'react'
import type { SchoolProfile, SchoolProfileCommand } from '@campus/contracts'
import { Button, Form } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'

const fields = [
  {
    name: 'address',
    label: 'Address',
    max: 200,
    placeholder: 'For example, 12 Lake Road, Hyderabad, Telangana 500034',
    wide: true,
  },
  {
    name: 'phone',
    label: 'Phone',
    max: 40,
    placeholder: 'For example, 040 2345 6789',
    type: 'tel',
  },
  {
    name: 'email',
    label: 'Email',
    max: 200,
    placeholder: 'For example, office@school.in',
    type: 'email',
  },
  { name: 'website', label: 'Website', max: 100, placeholder: 'For example, www.school.in' },
  { name: 'board', label: 'Board', max: 60, placeholder: 'For example, CBSE, New Delhi' },
  {
    name: 'affiliation',
    label: 'Affiliation number',
    max: 40,
    placeholder: 'For example, 3630123',
  },
] as const

export function SchoolProfilePage() {
  const { data: workspace, token, refresh } = useWorkspace()
  const { data, error, reload } = useReport<SchoolProfile>('school/profile')
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="the school profile" />
    )
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>School profile</h1>
          <p>
            Printed under {workspace.name} on receipts, report cards, certificates and payslips.
            Leave a box empty to leave that line out.
          </p>
        </div>
      </header>
      <section className="panel" aria-label="School profile">
        <Form
          key={data.version}
          onSubmit={async (event) => {
            event.preventDefault()
            if (saving) return
            const form = new FormData(event.currentTarget)
            const text = (name: string) => String(form.get(name) ?? '').trim()
            setSaving(true)
            setProblem('')
            try {
              await request('school/profile', token, {
                address: text('address'),
                phone: text('phone'),
                email: text('email'),
                website: text('website'),
                board: text('board'),
                affiliation: text('affiliation'),
                version: data.version,
              } satisfies SchoolProfileCommand)
              setNotice('School profile saved')
              // Every print reads these lines from the workspace.
              await Promise.all([reload(), refresh()])
            } catch (err) {
              setProblem((err as Error).message)
            } finally {
              setSaving(false)
            }
          }}
        >
          <fieldset disabled={saving}>
            <div className="grid finance-grid">
              {fields.map(({ name, label, max, placeholder, ...field }) => (
                <label key={name} className={'wide' in field ? 'full' : undefined}>
                  {label}
                  <input
                    name={name}
                    type={'type' in field ? field.type : 'text'}
                    maxLength={max}
                    placeholder={placeholder}
                    defaultValue={data[name]}
                    {...(name === 'phone' && {
                      pattern: '[0-9+\\(\\),\\/ \\-]*',
                      'data-pattern-message':
                        'Use digits, spaces, commas and + - ( ) / in the phone number.',
                    })}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          {problem && <div role="alert">{problem}</div>}
          <footer>
            <Button disabled={saving}>{saving ? 'Saving…' : 'Save school profile'}</Button>
          </footer>
        </Form>
      </section>
      {toast}
    </div>
  )
}
