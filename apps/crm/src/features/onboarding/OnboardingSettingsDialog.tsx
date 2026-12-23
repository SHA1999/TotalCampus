'use client'
import { useCallback, useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import {
  classList,
  className,
  classNumbers,
  admissionTypes,
  documentFormats,
  verificationModes,
  type DocumentRequirement,
  type OnboardingSettings,
  type RequirementCommand,
} from '@campus/contracts'
import { Button, Checkbox, Dialog, Form, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { rupeeInput, toPaise } from '@campus/workspace/features/forms/shared'

type Loaded = { settings: OnboardingSettings; requirements: DocumentRequirement[] }
const blank = (position: number): DocumentRequirement => ({
  id: '',
  name: '',
  description: '',
  mandatory: true,
  formats: ['pdf', 'jpg', 'png'],
  maxBytes: 2_000_000,
  needsExpiry: false,
  verification: 'Manual',
  year: null,
  grades: [],
  admissionType: null,
  position,
  active: true,
  version: 0,
})

export function OnboardingSettingsDialog({
  close,
  saved,
}: {
  close: () => void
  saved: (message: string) => void
}) {
  const { token } = useWorkspace()
  const [data, setData] = useState<Loaded>()
  const [editing, setEditing] = useState<DocumentRequirement>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      setData(await request<Loaded>('onboarding-settings', token))
    } catch (err) {
      setError((err as Error).message)
    }
  }, [token])
  useEffect(() => {
    void load()
  }, [load])
  const run = async (work: () => Promise<void>) => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await work()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const s = data?.settings
  return (
    <Dialog size="wide" title="Onboarding settings" close={() => !saving && close()}>
      {!data || !s ? (
        error ? (
          <div role="alert">{error}</div>
        ) : (
          <LoadingPanel label="settings" />
        )
      ) : (
        <>
          {editing && (
            // Keys stop React reusing the other form's inputs, which would keep their typed values.
            <Form
              key={'requirement-' + (editing.id || 'new')}
              onSubmit={(event) => {
                event.preventDefault()
                const form = new FormData(event.currentTarget)
                const text = (name: string) => String(form.get(name) ?? '').trim()
                const body: RequirementCommand = {
                  id: editing.id || crypto.randomUUID(),
                  name: text('name'),
                  description: text('description'),
                  mandatory: form.get('mandatory') === 'on',
                  formats: documentFormats.filter((f) => form.get('format-' + f) === 'on'),
                  maxMegabytes: Number(text('maxMegabytes')),
                  needsExpiry: form.get('needsExpiry') === 'on',
                  verification: text('verification') as RequirementCommand['verification'],
                  year: text('year') ? Number(text('year')) : null,
                  grades: form.getAll('grades').map(Number),
                  admissionType: (text('admissionType') ||
                    null) as RequirementCommand['admissionType'],
                  position: Number(text('position')),
                  active: form.get('active') === 'on',
                  version: editing.version,
                }
                void run(async () => {
                  await request('onboarding-settings/requirements', token, body)
                  setEditing(undefined)
                  saved('Document rule saved')
                  await load()
                })
              }}
            >
              <fieldset disabled={saving}>
                <div className="grid finance-grid thirds">
                  <label>
                    Document
                    <input
                      name="name"
                      required
                      minLength={2}
                      maxLength={80}
                      defaultValue={editing.name}
                    />
                  </label>
                  <label>
                    Checked by
                    <Select
                      name="verification"
                      label="Checked by"
                      defaultValue={editing.verification}
                      options={verificationModes.map((v) => ({
                        value: v,
                        label:
                          v === 'Auto'
                            ? 'Automatic checks'
                            : v === 'Provider'
                              ? 'Identity provider'
                              : 'Staff',
                      }))}
                    />
                  </label>
                  <label className="full">
                    What the family should upload
                    <input name="description" maxLength={300} defaultValue={editing.description} />
                  </label>
                  <fieldset className="full onboarding-checks">
                    <legend>File types</legend>
                    {documentFormats.map((f) => (
                      <label key={f}>
                        <Checkbox
                          name={'format-' + f}
                          defaultChecked={editing.formats.includes(f)}
                        />
                        {f.toUpperCase()}
                      </label>
                    ))}
                  </fieldset>
                  <label>
                    Largest file in MB
                    <input
                      name="maxMegabytes"
                      type="number"
                      min={0.1}
                      max={5}
                      step={0.1}
                      required
                      defaultValue={editing.maxBytes / 1_000_000}
                    />
                  </label>
                  <label>
                    Order
                    <input
                      name="position"
                      type="number"
                      min={1}
                      max={99}
                      required
                      defaultValue={editing.position}
                    />
                  </label>
                  <label>
                    Only for year
                    <input
                      name="year"
                      type="number"
                      min={2000}
                      max={2100}
                      placeholder="Any year"
                      defaultValue={editing.year ?? ''}
                    />
                  </label>
                  <label>
                    Only for admission type
                    <Select
                      name="admissionType"
                      label="Only for admission type"
                      defaultValue={editing.admissionType ?? ''}
                      options={[
                        { value: '', label: 'Any' },
                        ...admissionTypes.map((t) => ({ value: t, label: t })),
                      ]}
                    />
                  </label>
                  <fieldset className="full onboarding-checks">
                    <legend>Only for classes (none ticked means every class)</legend>
                    {classNumbers.map((n) => (
                      <label key={n}>
                        <Checkbox
                          name="grades"
                          value={String(n)}
                          defaultChecked={editing.grades.includes(n)}
                        />
                        {className(n)}
                      </label>
                    ))}
                  </fieldset>
                  <fieldset className="full onboarding-checks">
                    <legend>Rules</legend>
                    <label>
                      <Checkbox name="mandatory" defaultChecked={editing.mandatory} />
                      Required
                    </label>
                    <label>
                      <Checkbox name="needsExpiry" defaultChecked={editing.needsExpiry} />
                      Has an expiry date
                    </label>
                    <label>
                      <Checkbox name="active" defaultChecked={editing.active} /> In use
                    </label>
                  </fieldset>
                </div>
              </fieldset>
              {error && <div role="alert">{error}</div>}
              <footer>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={saving}
                  onClick={() => setEditing(undefined)}
                >
                  Back
                </Button>
                <Button disabled={saving}>{saving ? 'Saving…' : 'Save document rule'}</Button>
              </footer>
            </Form>
          )}
          <Form
            key="settings"
            hidden={!!editing}
            onSubmit={(event) => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              const text = (name: string) => String(form.get(name) ?? '').trim()
              const body = {
                idPrefix: text('idPrefix').toUpperCase(),
                idDigits: Number(text('idDigits')),
                referencePrefix: text('referencePrefix').toUpperCase(),
                linkDays: Number(text('linkDays')),
                reminderDays: text('reminderDays')
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .map(Number),
                paymentDays: Number(text('paymentDays')),
                identityCode: form.get('identityCode') === 'on',
                alwaysReview: form.get('alwaysReview') === 'on',
                autoInvite: form.get('autoInvite') === 'on',
                concessionLimit: toPaise(text('concessionLimit')),
                retentionDays: Number(text('retentionDays')),
                documentRetentionDays: Number(text('documentRetentionDays')),
                consentText: text('consentText'),
                version: s.version,
              }
              void run(async () => {
                await request('onboarding-settings', token, body)
                saved('Onboarding settings saved')
                close()
              })
            }}
          >
            <fieldset disabled={saving}>
              <div className="grid finance-grid thirds">
                <label>
                  Student ID prefix
                  <input
                    name="idPrefix"
                    required
                    pattern="[A-Za-z][A-Za-z0-9]{1,7}"
                    data-pattern-message="A prefix has 2 to 8 letters or numbers and starts with a letter, such as SCH."
                    defaultValue={s.idPrefix}
                  />
                  <small>Next: {s.nextStudentId}. Issued IDs never change.</small>
                </label>
                <label>
                  Digits in the number
                  <input
                    name="idDigits"
                    type="number"
                    min={4}
                    max={9}
                    required
                    defaultValue={s.idDigits}
                  />
                </label>
                <label>
                  Case reference prefix
                  <input
                    name="referencePrefix"
                    required
                    pattern="[A-Za-z][A-Za-z0-9]{1,7}"
                    data-pattern-message="A prefix has 2 to 8 letters or numbers and starts with a letter, such as SCH."
                    defaultValue={s.referencePrefix}
                  />
                </label>
                <label>
                  Link works for (days)
                  <input
                    name="linkDays"
                    type="number"
                    min={1}
                    max={60}
                    required
                    defaultValue={s.linkDays}
                  />
                </label>
                <label>
                  Remind after (days, comma separated)
                  <input
                    name="reminderDays"
                    pattern="\s*\d{1,2}(\s*,\s*\d{1,2}){0,4}\s*"
                    data-pattern-message="Enter up to five numbers of days with commas between them, such as 2, 5."
                    defaultValue={s.reminderDays.join(', ')}
                  />
                </label>
                <label>
                  Payment link works for (days)
                  <input
                    name="paymentDays"
                    type="number"
                    min={1}
                    max={30}
                    required
                    defaultValue={s.paymentDays}
                  />
                </label>
                <label>
                  Staff may grant concessions up to (₹)
                  <input
                    name="concessionLimit"
                    required
                    {...rupeeInput}
                    defaultValue={String(s.concessionLimit / 100)}
                  />
                </label>
                <label>
                  Clear closed cases after (days)
                  <input
                    name="retentionDays"
                    type="number"
                    min={30}
                    max={3650}
                    required
                    defaultValue={s.retentionDays}
                  />
                  <small>Removes the personal data of children who did not join.</small>
                </label>
                <label>
                  Delete documents after (days)
                  <input
                    name="documentRetentionDays"
                    type="number"
                    min={30}
                    max={3650}
                    required
                    defaultValue={s.documentRetentionDays}
                  />
                  <small>Counted from the day of admission.</small>
                </label>
                <fieldset className="full onboarding-checks">
                  <legend>Rules</legend>
                  <label>
                    <Checkbox name="identityCode" defaultChecked={s.identityCode} />
                    Text a code to the guardian’s mobile before the form opens
                  </label>
                  <label>
                    <Checkbox name="alwaysReview" defaultChecked={s.alwaysReview} />
                    Staff review every case, even when all checks pass
                  </label>
                  <label>
                    <Checkbox name="autoInvite" defaultChecked={s.autoInvite} /> Send the form link
                    to the family when a deal is won (otherwise staff copy or send it from the case)
                  </label>
                </fieldset>
                <label className="full">
                  Consent the guardian gives (version {s.consentVersion}; changing it starts a new
                  version)
                  <textarea
                    name="consentText"
                    rows={4}
                    minLength={20}
                    maxLength={2000}
                    required
                    defaultValue={s.consentText}
                  />
                </label>
              </div>
              <section className="onboarding-section" aria-label="Documents families upload">
                <strong>Documents families upload</strong>
                {data.requirements.length ? (
                  data.requirements.map((r) => (
                    <p key={r.id} className="onboarding-doc">
                      <span>
                        {r.name}
                        {!r.active && ' (not in use)'}
                        <small>
                          {r.mandatory ? 'Required' : 'Optional'} ·{' '}
                          {r.formats.join(', ').toUpperCase()} ·{' '}
                          {r.verification === 'Auto'
                            ? 'automatic'
                            : r.verification === 'Provider'
                              ? 'identity provider'
                              : 'staff'}{' '}
                          check
                          {r.grades.length ? ` · ${classList(r.grades)}` : ''}
                          {r.admissionType ? ` · ${r.admissionType} only` : ''}
                        </small>
                      </span>
                      <Button type="button" variant="secondary" onClick={() => setEditing(r)}>
                        Edit
                      </Button>
                    </p>
                  ))
                ) : (
                  <p className="finance-copy">No documents are asked for yet.</p>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditing(blank(data.requirements.length + 1))}
                >
                  <Plus size={15} /> Add a document
                </Button>
              </section>
            </fieldset>
            {error && <div role="alert">{error}</div>}
            <footer>
              <Button type="button" variant="secondary" disabled={saving} onClick={close}>
                Cancel
              </Button>
              <Button disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</Button>
            </footer>
          </Form>
        </>
      )}
    </Dialog>
  )
}
