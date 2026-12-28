'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { reminderDays, type StaffDocument } from '@campus/contracts'
import { Button, Dialog, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { FileView } from '@campus/workspace/features/documents/FileView'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { pretty } from '@campus/workspace/lib/format'
import { useWork } from '@campus/workspace/lib/useWork'

const DocumentDialog = dynamic(() => import('./DocumentDialog').then((m) => m.DocumentDialog), {
  loading: () => <LoadingOverlay />,
})

const daysTo = (day: string, today: string) =>
  Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000)
function Ends({ doc, today }: { doc: StaffDocument; today: string }) {
  if (doc.renewed) return <span className="badge s0">Renewed</span>
  if (!doc.ends) return null
  const left = daysTo(doc.ends, today)
  if (left > reminderDays) return null
  const [text, tone] =
    left < 0
      ? ['Expired', 's3']
      : [left ? `Ends in ${left} ${left === 1 ? 'day' : 'days'}` : 'Ends today', 's2']
  return (
    <span className={'badge ' + tone}>
      <i />
      {text}
    </span>
  )
}

export function DocumentList({
  person,
  today,
  documents,
  actions,
}: {
  person: string
  today: string
  documents: StaffDocument[]
  // Buttons for somebody who may change the documents.
  actions?: (doc: StaffDocument) => React.ReactNode
}) {
  const [open, setOpen] = useState<StaffDocument>()
  return (
    <>
      <ul className="staff-list">
        {documents.map((doc) => (
          <li key={doc.id}>
            <div>
              <strong>{doc.title}</strong> <Ends doc={doc} today={today} />
              <small>
                {[
                  doc.kind !== doc.title && doc.kind,
                  doc.starts && 'from ' + pretty(doc.starts, true),
                  doc.ends && 'to ' + pretty(doc.ends, true),
                  !doc.file && 'no file yet',
                  actions && doc.shared && 'visible in My HR',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>
            <div className="staff-list-actions">
              {doc.file && (
                <button
                  className="text-action"
                  aria-label={'Open ' + doc.title}
                  onClick={() => setOpen(doc)}
                >
                  Open
                </button>
              )}
              {actions?.(doc)}
            </div>
          </li>
        ))}
      </ul>
      {open?.file && (
        <Dialog size="large" title={open.title} close={() => setOpen(undefined)}>
          <div className="document-viewer">
            <FileView
              path={`hrms/staff/${person}/documents/${open.id}/file`}
              name={open.file.name}
              kind={open.file.kind}
              bytes={open.file.bytes}
              label={open.title}
            />
          </div>
        </Dialog>
      )}
    </>
  )
}

export function DocumentsPanel({
  id,
  name,
  documents,
  today,
  saved,
}: {
  id: string
  name: string
  documents: StaffDocument[]
  today: string
  saved: () => void
}) {
  const { token } = useWorkspace()
  const { working, run } = useWork()
  const { ask, confirmation } = useConfirmation()
  const [editing, setEditing] = useState<{ old?: StaffDocument; renews?: StaffDocument }>()
  const [error, setError] = useState('')
  async function remove(doc: StaffDocument) {
    const sure = await ask({
      title: `Remove ${doc.title}?`,
      description: 'The document and its file are deleted. This cannot be undone.',
      action: 'Remove document',
      destructive: true,
    })
    if (!sure) return
    await run(doc.id, async () => {
      setError('')
      try {
        await request(`hrms/staff/${id}/documents/${doc.id}/remove`, token, {})
        saved()
      } catch (err) {
        setError((err as Error).message)
      }
    })
  }
  return (
    <section className="panel" aria-labelledby="staff-documents">
      <div className="finance-heading">
        <h2 id="staff-documents">Documents and contracts</h2>
        <Button variant="secondary" onClick={() => setEditing({})}>
          <Plus size={14} /> Add document
        </Button>
      </div>
      {error && <div role="alert">{error}</div>}
      {documents.length ? (
        <DocumentList
          person={id}
          today={today}
          documents={documents}
          actions={(doc) => (
            <>
              <button
                className="text-action"
                aria-label={'Edit ' + doc.title}
                onClick={() => setEditing({ old: doc })}
              >
                Edit
              </button>
              {doc.ends && !doc.renewed && (
                <button
                  className="text-action"
                  aria-label={'Renew ' + doc.title}
                  onClick={() => setEditing({ renews: doc })}
                >
                  Renew
                </button>
              )}
              <button
                className="text-action"
                aria-label={'Remove ' + doc.title}
                disabled={!!working}
                onClick={() => void remove(doc)}
              >
                {working === doc.id ? 'Removing…' : 'Remove'}
              </button>
            </>
          )}
        />
      ) : (
        <p className="staff-account">No contract or document yet.</p>
      )}
      <p className="staff-account staff-pay-note">
        Files are stored encrypted. Opening one is written in the audit log.
      </p>
      {editing && (
        <DocumentDialog
          {...editing}
          person={id}
          name={name}
          today={today}
          close={() => setEditing(undefined)}
          done={() => {
            setEditing(undefined)
            saved()
          }}
        />
      )}
      {confirmation}
    </section>
  )
}
