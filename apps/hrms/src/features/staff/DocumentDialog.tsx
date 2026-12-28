'use client'
import { useRef, useState } from 'react'
import {
  staffDocumentKinds,
  staffFileLimit,
  type StaffDocument,
  type StaffDocumentCommand,
} from '@campus/contracts'
import { Checkbox, DatePicker, Select } from '@campus/ui'
import { request, sendStaffFile } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { pretty } from '@campus/workspace/lib/format'

export function DocumentDialog({
  person,
  name,
  today,
  old,
  renews,
  close,
  done,
}: {
  person: string
  name: string
  today: string
  old?: StaffDocument
  // The document that the new one takes over from.
  renews?: StaffDocument
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const from = old ?? renews
  const [kind, setKind] = useState<string>(from?.kind ?? 'Employment contract')
  // Set once the dates are saved. A file that is refused then does not make the next try a stale one.
  const saved = useRef<number>(undefined)
  const contract = kind === 'Employment contract'
  return (
    <ActionDialog
      title={
        old ? 'Edit ' + old.title : renews ? 'Renew ' + renews.title : 'Add a document of ' + name
      }
      action="Save document"
      size="wide"
      close={() => (saved.current ? done() : close())}
      submit={async (form, requestId) => {
        const text = (field: string) => String(form.get(field) ?? '').trim()
        const file = form.get('file')
        const chosen = file instanceof File && file.size ? file : undefined
        if (chosen && chosen.size > staffFileLimit)
          throw new Error('This file is larger than 5 MB.')
        const id = old?.id ?? requestId
        const body = {
          id,
          kind: kind as StaffDocument['kind'],
          title: text('title') || kind,
          starts: text('starts') || null,
          ends: text('ends') || null,
          shared: form.has('shared'),
          renews: old ? old.renews : (renews?.id ?? null),
          version: saved.current ?? old?.version ?? 0,
        } satisfies StaffDocumentCommand
        const { version } = await request<{ version: number }>(
          `hrms/staff/${person}/documents`,
          token,
          body,
        )
        saved.current = version
        if (chosen) await sendStaffFile(person, id, token, chosen)
        done()
      }}
    >
      {renews?.ends && (
        <p className="full finance-copy">
          Takes over from the one that ends on {pretty(renews.ends, true)}. That one stays in the
          list and needs no more reminders.
        </p>
      )}
      <label>
        Type
        <Select label="Type" value={kind} onChange={setKind} options={[...staffDocumentKinds]} />
      </label>
      <label>
        Name (optional)
        <input
          name="title"
          minLength={2}
          maxLength={100}
          placeholder={kind}
          defaultValue={from && from.title !== from.kind ? from.title : ''}
        />
      </label>
      <DatePicker
        label={contract ? 'First day (optional)' : 'Issued on (optional)'}
        name="starts"
        today={today}
        defaultValue={old?.starts}
      />
      <DatePicker
        label={contract ? 'Last day (optional)' : 'Expires on (optional)'}
        name="ends"
        today={today}
        defaultValue={old?.ends}
      />
      <label className="full">
        {old?.file ? 'Replace the file (optional)' : 'File (optional)'}
        <input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" />
        <small>
          PDF, JPG or PNG, up to 5 MB.
          {old?.file && ` Now: ${old.file.name}.`} You can save the dates first and add the file
          later.
        </small>
      </label>
      <label className="check full">
        <Checkbox name="shared" defaultChecked={from?.shared ?? false} />
        {name} can open it in My HR
      </label>
    </ActionDialog>
  )
}
