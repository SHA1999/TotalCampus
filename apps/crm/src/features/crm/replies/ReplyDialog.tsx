import { LoaderCircle } from 'lucide-react'
import { Button, Checkbox, Dialog, Form } from '@campus/ui'
import { pretty } from '@campus/workspace/lib/format'
import type { CRMData } from '../records'
import type { Modal, Send } from '../editor/types'
import type { Asked } from './enquiry'
import { QuotationBox } from './QuotationBox'
import { ReplyTopics } from './ReplyTopics'
import { ReplyWording } from './ReplyWording'
import { useReply, type ReplyKind } from './useReply'

// Answers an enquiry in one email: the family's view on the left, what goes into it on the right.
export function ReplyDialog(props: {
  data: CRMData
  lead: string
  kind: ReplyKind
  asked: Asked
  token: string
  send: Send
  edit: (m: Modal) => void
  close: () => void
}) {
  const model = useReply(props)
  const { busy, preview, writing } = model
  const close = () => {
    if (!busy) props.close()
  }
  return (
    <Dialog size="large" title={'Reply to ' + model.guardian} close={close}>
      <Form onSubmit={model.submit}>
        <div className="grid dialog-panes reply-panes">
          <div className="dialog-main">
            <div className="full reply-to">
              <span>To {model.email}</span>
              <Button
                type="button"
                variant="secondary"
                disabled={!model.draft || !model.grade}
                onClick={() => model.setWriting(!writing)}
              >
                {writing ? 'Show the email' : 'Edit the wording'}
              </Button>
            </div>
            {model.loadError && (
              <p className="full late" role="status">
                {model.loadError}
              </p>
            )}
            {!model.grade ? (
              <p className="full blank">Choose the class to see the reply.</p>
            ) : writing ? (
              <ReplyWording model={model} />
            ) : (
              <>
                {model.failed && (
                  <p className="full late" role="status">
                    {model.failed}
                  </p>
                )}
                {preview ? (
                  <iframe
                    className="full"
                    title="What the family gets"
                    sandbox=""
                    srcDoc={preview.html}
                  />
                ) : (
                  !model.failed && <p className="full blank">Preparing the email…</p>
                )}
              </>
            )}
          </div>
          <div className="dialog-side">
            <ReplyTopics
              model={model}
              write={(topic) => {
                props.close()
                props.edit({ kind: 'answer', topic })
              }}
            />
            {model.quoting && <QuotationBox model={model} />}
          </div>
        </div>
        {model.error && <div role="alert">{model.error}</div>}
        <footer>
          {!model.closed && (
            <label className="check reply-remind">
              <Checkbox
                checked={model.remind}
                onCheckedChange={(v) => model.setRemind(v === true)}
              />
              Remind me to follow up on {pretty(model.followUp)}
            </label>
          )}
          {model.quoting && (
            <Button type="button" variant="secondary" disabled={busy} onClick={model.openPdf}>
              Open the PDF
            </Button>
          )}
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button disabled={busy || !model.draft || !model.grade} aria-busy={busy || undefined}>
            {busy && <LoaderCircle className="spin" size={16} aria-hidden />}
            Send reply
          </Button>
        </footer>
      </Form>
      {model.confirmation}
    </Dialog>
  )
}
