'use client'
import { useState } from 'react'
import {
  classNumbers,
  classTitle,
  type CertificateParents,
  type SchoolProfile,
  type SchoolProfileCommand,
} from '@campus/contracts'
import { Button, Checkbox, Form, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { LogoPanel } from './LogoPanel'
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
  {
    name: 'gstin',
    label: 'GST number (optional)',
    max: 15,
    placeholder: 'For example, 36ABCDE1234F1Z5',
    help: 'With it, you can set a GST rate on fees, uniforms and transport. Bills then show the tax.',
  },
] as const

const never = 'never'
export function SchoolProfilePage() {
  const { data: workspace, token, refresh } = useWorkspace()
  const { data, error, reload } = useReport<SchoolProfile>('school/profile')
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const [chosen, setChosen] = useState<string>()
  const { setNotice, toast } = useNotice()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="the school profile" />
    )
  const helpTo = chosen ?? String(data.parentsHelpTo ?? never)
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
      <LogoPanel
        saved={(message) => {
          setNotice(message)
          void refresh()
        }}
      />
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
                gstin: text('gstin'),
                ownAdmissionNumbers: form.has('ownAdmissionNumbers'),
                sharedClassTeachers: form.has('sharedClassTeachers'),
                parentsHelpTo: helpTo === never ? null : Number(helpTo),
                certificateParents: text('certificateParents') as CertificateParents,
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
                    {...(name === 'gstin' && {
                      pattern: '[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][1-9A-Za-z][Zz][0-9A-Za-z]',
                      'data-pattern-message':
                        'Check the GST number. It has 15 letters and digits, such as 36ABCDE1234F1Z5.',
                    })}
                  />
                  {'help' in field && <small>{field.help}</small>}
                </label>
              ))}
              <label className="check full">
                <Checkbox name="ownAdmissionNumbers" defaultChecked={data.ownAdmissionNumbers} />
                Students can have the school’s own admission numbers. Others get a number like
                TC-0001.
              </label>
              <label className="check full">
                <Checkbox name="sharedClassTeachers" defaultChecked={data.sharedClassTeachers} />
                One teacher can be the class teacher of more than one section
              </label>
              <label>
                Parents may hand in homework up to
                <Select
                  label="Parents may hand in homework up to"
                  value={helpTo}
                  onChange={setChosen}
                  options={[
                    { value: never, label: 'Never' },
                    ...classNumbers.map((x) => ({ value: String(x), label: classTitle(x) })),
                  ]}
                />
                <small>
                  They can also open the link of an online class. In higher classes the student does
                  both. Quizzes are always for the student.
                </small>
              </label>
              <label>
                Parents named on certificates
                <Select
                  name="certificateParents"
                  label="Parents named on certificates"
                  defaultValue={data.certificateParents}
                  options={[
                    { value: 'Both', label: 'Father and mother' },
                    { value: 'Father', label: 'Father only' },
                    { value: 'Mother', label: 'Mother only' },
                  ]}
                />
                <small>
                  On bonafide and transfer certificates. When the chosen name is not on record, the
                  other parent is printed.
                </small>
              </label>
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
