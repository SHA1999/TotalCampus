'use client'
import { useState } from 'react'
import type { CaseDocument, DocumentDecision } from '@campus/contracts'
import { Button, Dialog, Form } from '@campus/ui'
import { FileView } from '@campus/workspace/features/documents/FileView'
import { pretty } from '@campus/workspace/lib/format'

// Shows a family's document beside the decision about it, so staff never decide unseen.
export function DocumentViewer({
  caseId,
  doc,
  student,
  decide,
  close,
}: {
  caseId: string
  doc: CaseDocument
  student: string
  // Missing when the case is past its review.
  decide?: (decision: DocumentDecision['decision'], reason: string) => Promise<boolean>
  close: () => void
}) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(false)
  const [saving, setSaving] = useState(false)
  const save = async (decision: DocumentDecision['decision'], reason = '') => {
    if (!decide || saving) return
    setSaving(true)
    setError('')
    try {
      if (await decide(decision, reason)) close()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog size="large" title={`${doc.requirement} · ${student}`} close={() => !saving && close()}>
      <div className="document-viewer">
        <FileView
          path={`onboarding/${caseId}/documents/${doc.id}/file`}
          name={doc.name}
          kind={doc.kind}
          bytes={doc.bytes}
          label={`${doc.requirement} of ${student}`}
          facts={`sent ${pretty(doc.uploaded, true)}${doc.expiresOn ? ` · expires ${pretty(doc.expiresOn, true)}` : ''}`}
          opened={() => setReady(true)}
        />
        {error && <div role="alert">{error}</div>}
        {decide && (
          <Form
            onSubmit={(event) => {
              event.preventDefault()
              const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
              void save('Correction requested', reason)
            }}
          >
            {asking && (
              <div className="grid">
                <label className="full">
                  What should the family fix? They will see this.
                  <textarea
                    name="reason"
                    required
                    minLength={3}
                    maxLength={300}
                    rows={2}
                    autoFocus
                  />
                </label>
              </div>
            )}
            <footer>
              {asking ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={saving}
                    onClick={() => setAsking(false)}
                  >
                    Back
                  </Button>
                  <Button disabled={saving}>Save request</Button>
                </>
              ) : (
                <>
                  <Button
                    key="ask"
                    type="button"
                    variant="secondary"
                    disabled={saving}
                    onClick={() => setAsking(true)}
                  >
                    Ask to fix
                  </Button>
                  {(doc.status !== 'Verified' || !doc.reviewer) && (
                    <Button
                      key="verify"
                      type="button"
                      disabled={saving || !ready}
                      onClick={() => void save('Verified')}
                    >
                      Verify
                    </Button>
                  )}
                </>
              )}
            </footer>
          </Form>
        )}
      </div>
    </Dialog>
  )
}
