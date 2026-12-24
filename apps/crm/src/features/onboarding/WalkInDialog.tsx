'use client'
import { useState } from 'react'
import { classOptions } from '@campus/contracts'
import { Button, Dialog, Form, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

// A family at the admissions desk. Staff enter who they are, and the case opens straight away;
// the lead behind it is made for them, so this admission is one case like any other.
export function WalkInDialog({
  close,
  opened,
}: {
  close: () => void
  opened: (id: string, existing: boolean) => void
}) {
  const { token } = useWorkspace()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // One ID per family, so a retry after a lost answer does not open a second case.
  const [id] = useState(() => crypto.randomUUID())
  return (
    <Dialog title="Admit a walk-in family" close={() => !saving && close()}>
      <Form
        onSubmit={async (ev) => {
          ev.preventDefault()
          if (saving) return
          const form = new FormData(ev.currentTarget)
          const field = (name: string) => String(form.get(name) ?? '').trim()
          setSaving(true)
          setError('')
          try {
            const result = await request<{ id: string; existing: boolean }>(
              'onboarding/walk-in',
              token,
              {
                id,
                student: field('student'),
                guardian: field('guardian'),
                phone: field('phone'),
                email: field('email'),
                grade: Number(field('grade')),
              },
            )
            opened(result.id, result.existing)
          } catch (err) {
            setError((err as Error).message)
          } finally {
            setSaving(false)
          }
        }}
      >
        <p className="finance-copy">
          Opens the admission case now, without a lead to create first. Next, fill in the form with
          the family and add their documents, choose the class section, then take the fee.
        </p>
        <fieldset disabled={saving}>
          <div className="grid finance-grid">
            <label>
              Student name
              <input name="student" required minLength={2} maxLength={80} autoComplete="off" />
            </label>
            <label>
              Class
              <Select required name="grade" placeholder="Select class" options={classOptions} />
            </label>
            <label>
              Parent or guardian
              <input name="guardian" required minLength={2} maxLength={80} autoComplete="off" />
            </label>
            <label>
              Mobile number
              <input
                name="phone"
                required
                inputMode="numeric"
                pattern="[6-9][0-9]{9}"
                maxLength={10}
                title="Enter a 10 digit mobile number."
                autoComplete="off"
              />
            </label>
            <label className="full">
              Email (optional)
              <input name="email" type="email" maxLength={120} autoComplete="off" />
            </label>
          </div>
        </fieldset>
        {error && <div role="alert">{error}</div>}
        <footer>
          <Button type="button" variant="secondary" disabled={saving} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Opening…' : 'Open admission case'}
          </Button>
        </footer>
      </Form>
    </Dialog>
  )
}
