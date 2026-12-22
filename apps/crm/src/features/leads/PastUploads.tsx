import { useState } from 'react'
import type { LeadImport } from '@campus/contracts'
import { useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useReport } from '@campus/workspace/features/forms/shared'
import { stamp } from '../crm/format'

// The last 20 lists, each with an undo for seven days.
export function PastUploads({ changed }: { changed: () => void }) {
  const { token } = useWorkspace()
  const { data, error, reload } = useReport<LeadImport[]>('leads/imports')
  const { ask, confirmation } = useConfirmation()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')

  async function undo(item: LeadImport) {
    const sure = await ask({
      title: 'Undo this upload?',
      description: `Leads from ${item.origin} that nobody has worked on will be deleted. Leads with a message, a change or a deal stay.`,
      action: 'Undo upload',
      destructive: true,
    })
    if (!sure) return
    setBusy(true)
    setFailure('')
    try {
      const r = await request<{ removed: number; kept: number }>(
        'leads/imports/' + item.id + '/undo',
        token,
        {},
      )
      setMessage(
        `${r.removed} removed` +
          (r.kept ? `, ${r.kept} kept because someone has worked on them` : ''),
      )
      await reload()
      changed()
    } catch (e) {
      setFailure((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {confirmation}
      {(error || failure) && <div role="alert">{error || failure}</div>}
      {message && <p role="status">{message}</p>}
      {!data && !error && <p>Loading…</p>}
      {data?.length === 0 && <p>No lists have been uploaded yet.</p>}
      {data?.map((i) => (
        <div key={i.id} className="past-upload">
          <div>
            <b>{i.origin}</b>
            <small>
              {i.saved} of {i.total} rows added · {i.fileName}
            </small>
            <small>
              {i.by} · {stamp(i.created)}
              {i.undone ? ` · undone, ${i.removed} removed` : ''}
            </small>
          </div>
          {i.canUndo && (
            <button className="text-action danger" disabled={busy} onClick={() => void undo(i)}>
              Undo
            </button>
          )}
        </div>
      ))}
    </>
  )
}
