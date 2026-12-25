import { Check } from 'lucide-react'
import type { RecordsModel } from './useRecords'
import dynamic from 'next/dynamic'
import { LoadingOverlay } from '../../layouts/Loading'

const Editor = dynamic(() => import('../admissions/EnquiryEditor').then((m) => m.Editor), {
  loading: LoadingOverlay,
})
export function RecordDialogs({ model }: { model: RecordsModel }) {
  const { write, setEditing, editing, openInbox, token, done, notice, reload } = model
  return (
    <>
      {editing && (
        <Editor
          readonly={!write}
          inbox={
            editing === 'new'
              ? undefined
              : () => {
                  const id = editing.id
                  setEditing(null)
                  openInbox(id)
                }
          }
          entry={editing === 'new' ? undefined : editing}
          token={token}
          close={(stale) => {
            setEditing(null)
            if (stale) reload()
          }}
          done={done}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          <Check size={17} />
          {notice}
        </div>
      )}
    </>
  )
}
