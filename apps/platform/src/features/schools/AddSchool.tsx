import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { PlatformPlan, PlatformSettings, SchoolAdded } from '@campus/contracts'
import { Button, Dialog, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'

const idOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/\b(school|high|public|the|of|international|academy)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '')
const codeOf = (id: string) => id.replace(/-/g, '').toUpperCase().slice(0, 10)

export function AddSchool({
  close,
  done,
  show,
}: {
  close: () => void
  done: () => void
  show: (school: string) => void
}) {
  const { token } = useWorkspace()
  const plans = useQuery<PlatformPlan[]>('platform/plans').data
  const settings = useQuery<PlatformSettings>('platform/settings').data
  const [name, setName] = useState('')
  const [id, setId] = useState<string>()
  const [code, setCode] = useState<string>()
  const [added, setAdded] = useState<SchoolAdded & { name: string }>()
  if (added)
    return (
      <Handover
        added={added}
        close={() => {
          close()
          show(added.school)
        }}
      />
    )
  const shownId = id ?? idOf(name)
  return (
    <ActionDialog
      title="Add a school"
      action="Add school"
      size="wide"
      close={close}
      disabled={!plans || !settings}
      submit={async (form) => {
        const field = (key: string) => String(form.get(key) ?? '').trim()
        const made = await request<SchoolAdded>('platform/schools', token, {
          id: field('id'),
          name: field('name'),
          code: field('code'),
          admin: field('admin'),
          city: field('city'),
          phone: field('phone'),
          email: field('email'),
          planId: field('plan') || null,
          trialDays: Number(field('trialDays')),
        })
        setAdded({ ...made, name: field('name') })
        done()
      }}
    >
      <label className="full">
        School name
        <input
          name="name"
          required
          minLength={2}
          maxLength={120}
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Permanent ID
        <input
          name="id"
          required
          pattern="[a-z][a-z0-9\-]{1,29}"
          data-pattern-message="Use 2 to 30 small letters, numbers or hyphens, starting with a letter."
          autoComplete="off"
          spellCheck={false}
          value={shownId}
          onChange={(e) => setId(e.target.value.toLowerCase())}
        />
        <small>Part of every username. It cannot change later.</small>
      </label>
      <label>
        School code
        <input
          name="code"
          required
          pattern="[A-Z0-9]{4,10}"
          data-pattern-message="Use 4 to 10 letters or numbers."
          autoComplete="off"
          spellCheck={false}
          value={code ?? codeOf(shownId)}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <small>Families type it in the phone app.</small>
      </label>
      <label>
        First administrator
        <input name="admin" required minLength={2} maxLength={120} autoComplete="off" />
      </label>
      <label>
        City
        <input name="city" maxLength={80} autoComplete="off" />
      </label>
      <label>
        Mobile number
        <input
          name="phone"
          inputMode="numeric"
          pattern="[6-9]\d{9}"
          data-pattern-message="Enter a 10-digit mobile number."
          autoComplete="off"
        />
      </label>
      <label>
        Email
        <input name="email" type="email" maxLength={200} autoComplete="off" />
      </label>
      <label>
        Plan after the trial
        <Select
          label="Plan after the trial"
          name="plan"
          placeholder="Decide later"
          options={(plans ?? [])
            .filter((p) => p.active)
            .map((p) => ({ value: p.id, label: p.name }))}
        />
      </label>
      <label>
        Days of free trial
        <input
          key={settings?.trialDays}
          name="trialDays"
          type="number"
          required
          min={1}
          max={180}
          defaultValue={settings?.trialDays}
        />
      </label>
    </ActionDialog>
  )
}

// The only time the password can be seen, so closing this is a choice and not a slip.
function Handover({ added, close }: { added: SchoolAdded & { name: string }; close: () => void }) {
  const { sso } = useWorkspace()
  const [copied, setCopied] = useState(false)
  const username = sso ? `${added.login}@${added.school}` : added.login
  const text = `${added.name}\nAddress: ${window.location.origin}\nUsername: ${username}\nPassword: ${added.password}`
  return (
    <Dialog title={added.name + ' is ready'} close={close}>
      <div className="owner-handover">
        <p>
          Give these details to the first administrator in person or by phone.{' '}
          <strong>The password is not shown again.</strong>
          {sso && ' They choose their own password when they first sign in.'}
        </p>
        <dl>
          <dt>Username</dt>
          <dd>{username}</dd>
          <dt>Password</dt>
          <dd>
            <code>{added.password}</code>
          </dd>
        </dl>
      </div>
      <footer>
        <Button
          variant="secondary"
          onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? 'Copied' : 'Copy details'}
        </Button>
        <Button onClick={close}>Open the school’s account</Button>
      </footer>
    </Dialog>
  )
}
