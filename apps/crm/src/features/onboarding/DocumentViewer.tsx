'use client'
import { useEffect, useState } from 'react'
import { Download, ExternalLink } from 'lucide-react'
import type { CaseDocument, DocumentDecision } from '@campus/contracts'
import { Button, Dialog, Form } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { pretty } from '@campus/workspace/lib/format'

const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? Math.max(1, Math.round(bytes / 1024)) + ' KB'
    : (bytes / 1024 / 1024).toFixed(1) + ' MB'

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
  const { token } = useWorkspace()
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(false)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let made = ''
    let left = false
    void (async () => {
      try {
        const response = await fetch(`/api/onboarding/${caseId}/documents/${doc.id}/file`, {
          headers: token ? { Authorization: 'Bearer ' + token } : {},
          cache: 'no-store',
        })
        if (!response.ok) {
          const info = await response.json().catch(() => null)
          throw Error(info?.message ?? 'This file could not be opened.')
        }
        const file = await response.blob()
        if (left) return
        made = URL.createObjectURL(file)
        setUrl(made)
      } catch (err) {
        if (!left) setError((err as Error).message)
      }
    })()
    return () => {
      left = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [caseId, doc.id, token])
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
  const picture = doc.kind.startsWith('image/')
  return (
    <Dialog size="large" title={`${doc.requirement} · ${student}`} close={() => !saving && close()}>
      <div className="document-viewer">
        <p className="document-facts">
          {doc.name} · {size(doc.bytes)} · sent {pretty(doc.uploaded, true)}
          {doc.expiresOn && ` · expires ${pretty(doc.expiresOn, true)}`}
          {url && (
            <>
              <a className="text-action" href={url} target="_blank" rel="noreferrer">
                <ExternalLink size={14} /> Open in a new tab
              </a>
              <a className="text-action" href={url} download={doc.name}>
                <Download size={14} /> Download
              </a>
            </>
          )}
        </p>
        <div className="document-page">
          {url ? (
            picture ? (
              // The file is private and already in the page, so there is nothing to optimise.
              <img src={url} alt={`${doc.requirement} of ${student}`} />
            ) : (
              <iframe src={url} title={`${doc.requirement} of ${student}`} />
            )
          ) : (
            !error && <LoadingPanel label="document" />
          )}
        </div>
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
                      disabled={saving || !url}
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
