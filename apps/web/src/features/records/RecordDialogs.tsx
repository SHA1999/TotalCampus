import { Check } from 'lucide-react'
import { Button, Dialog } from '@campus/ui'
import { money } from '@/lib/format'
import { Editor } from '@/features/admissions/EnquiryEditor'
import { LessonPreview } from '@/features/learning/LessonPreview'
import type { RecordsModel } from '@/features/records/useRecords'

export function RecordDialogs({ model }: { model: RecordsModel }) {
  const {
    write,
    busy,
    setEditing,
    setLesson,
    setPaying,
    editing,
    openInbox,
    token,
    done,
    lesson,
    load,
    paying,
    payment,
    notice,
  } = model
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
          close={() => setEditing(null)}
          done={done}
        />
      )}
      {lesson && (
        <LessonPreview
          student={lesson}
          token={token}
          close={() => setLesson(null)}
          refresh={() => {
            void load()
          }}
        />
      )}
      {paying && (
        <Dialog title="Record demo payment" close={() => setPaying(null)}>
          <div className="switcher">
            <p>
              Record {money(paying.amount)} for <b>{paying.student}</b>? This settles the demo
              admission fee. No money will move.
            </p>
          </div>
          <footer>
            <Button variant="secondary" onClick={() => setPaying(null)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={payment}>
              Confirm payment
            </Button>
          </footer>
        </Dialog>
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
