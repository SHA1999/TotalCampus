'use client'
import { useCallback, useState } from 'react'
import { classOptions, type KnownParent } from '@campus/contracts'
import { Button, Dialog, Form, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { academicLabel } from '@campus/workspace/lib/format'
import { branchOptions, useBranches } from '@campus/workspace/features/branches/Branches'
import { ParentFields, useParents } from '@campus/workspace/features/families/ParentFields'
import { KnownFamily } from '@campus/workspace/features/families/KnownFamily'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

// A family at the admissions desk. Staff enter who they are, and the case opens straight away;
// the lead behind it is made for them, so this admission is one case like any other.
export function WalkInDialog({
  years,
  year,
  close,
  opened,
}: {
  years: number[]
  year: number
  close: () => void
  opened: (id: string, existing: boolean) => void
}) {
  const { token } = useWorkspace()
  const { open } = useBranches()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // One ID per family, so a retry after a lost answer does not open a second case.
  const [id] = useState(() => crypto.randomUUID())
  const [phone, setPhone] = useState('')
  const [student, setStudent] = useState('')
  const [parent, setParent] = useState<KnownParent | null>(null)
  const parents = useParents(undefined)
  const { recognise } = parents
  const choose = useCallback(
    (p: KnownParent | null) => {
      setParent(p)
      if (p) recognise(p.name)
    },
    [recognise],
  )
  return (
    <Dialog title="Admit a walk-in family" size="wide" close={() => !saving && close()}>
      <Form
        onSubmit={async (ev) => {
          ev.preventDefault()
          if (saving) return
          const form = new FormData(ev.currentTarget)
          const field = (name: string) => String(form.get(name) ?? '').trim()
          const main = parents.personOf(parents.contact)
          setSaving(true)
          setError('')
          try {
            const result = await request<{ id: string; existing: boolean }>(
              'onboarding/walk-in',
              token,
              {
                id,
                student: field('student'),
                guardian: main.name,
                relationship: main.relationship,
                parents: parents.values,
                phone: field('phone'),
                email: field('email'),
                grade: Number(field('grade')),
                year: Number(field('year')),
                branch: field('branch') || null,
                knownParent: parent?.id ?? null,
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
        <fieldset disabled={saving}>
          <div className="grid finance-grid">
            <p className="full finance-copy">
              Opens the admission case now, without a lead to create first. Next, fill in the form
              with the family and add their documents, choose the class section, then take the fee.
            </p>
            <label className="full">
              Student name
              <input
                name="student"
                required
                minLength={2}
                maxLength={80}
                autoComplete="off"
                value={student}
                onChange={(ev) => setStudent(ev.target.value)}
              />
            </label>
            <label>
              Class
              <Select required name="grade" placeholder="Select class" options={classOptions} />
            </label>
            <label>
              Joining in
              <Select
                name="year"
                label="Joining in"
                defaultValue={String(year)}
                options={years.map((y) => ({ value: String(y), label: academicLabel(y) }))}
              />
            </label>
            <ParentFields parents={parents} />
            <label>
              Mobile number of the main contact
              <input
                name="phone"
                required
                inputMode="numeric"
                pattern="[6-9][0-9]{9}"
                maxLength={10}
                data-pattern-message="Enter a 10-digit mobile number that starts with 6, 7, 8 or 9."
                autoComplete="off"
                value={phone}
                onChange={(ev) => setPhone(ev.target.value)}
              />
            </label>
            <KnownFamily
              phone={phone}
              student={student}
              token={token}
              chosen={parent}
              choose={choose}
            />
            {open.length > 1 && (
              <label className="full">
                Branch
                <Select
                  required
                  name="branch"
                  label="Branch"
                  placeholder="Select branch"
                  options={branchOptions(open)}
                />
              </label>
            )}
            <label>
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
