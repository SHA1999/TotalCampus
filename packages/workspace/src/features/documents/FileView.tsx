'use client'
import { useEffect, useState } from 'react'
import { Download, ExternalLink } from 'lucide-react'
import { openFile } from '@campus/api-client'
import { LoadingPanel } from '../../layouts/Loading'
import { useWorkspace } from '../../layouts/workspace'
import './file.css'

export const documentSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? Math.max(1, Math.round(bytes / 1024)) + ' KB'
    : (bytes / 1024 / 1024).toFixed(1) + ' MB'

// A private PDF or picture, fetched with the session and shown inside a large dialog. Put it in a
// "document-viewer" together with anything that belongs below it.
export function FileView({
  path,
  name,
  kind,
  bytes,
  label,
  facts,
  opened,
}: {
  path: string
  name: string
  kind: string
  bytes: number
  // What the file is and whose, for people who cannot see it.
  label: string
  facts?: string
  opened?: () => void
}) {
  const { token } = useWorkspace()
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let made = ''
    let left = false
    openFile(path, token).then(
      (file) => {
        if (left) return
        made = URL.createObjectURL(file)
        setUrl(made)
        opened?.()
      },
      (err: Error) => {
        if (!left) setError(err.message)
      },
    )
    return () => {
      left = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [path, token])
  return (
    <>
      <p className="document-facts">
        {name} · {documentSize(bytes)}
        {facts && ` · ${facts}`}
        {url && (
          <>
            <a className="text-action" href={url} target="_blank" rel="noreferrer">
              <ExternalLink size={14} /> Open in a new tab
            </a>
            <a className="text-action" href={url} download={name}>
              <Download size={14} /> Download
            </a>
          </>
        )}
      </p>
      <div className="document-page">
        {url ? (
          kind.startsWith('image/') ? (
            // The file is private and already in the page, so there is nothing to optimise.
            <img src={url} alt={label} />
          ) : (
            <iframe src={url} title={label} />
          )
        ) : (
          !error && <LoadingPanel label="document" />
        )}
      </div>
      {error && <div role="alert">{error}</div>}
    </>
  )
}
