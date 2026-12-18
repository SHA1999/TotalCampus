import { useConfirmation } from '@campus/ui'
import { useEffect, useState } from 'react'
import { Download, Play, Trash2 } from 'lucide-react'
import { type Media } from '@campus/contracts'
import { request } from '@campus/api-client'
import { Send } from '../editor/types'
import { stamp } from '../format'

export function FileItem({
  file,
  token,
  send,
  admin,
}: {
  file: Media
  token: string
  send: Send
  admin: boolean
}) {
  const [src, setSrc] = useState(''),
    [error, setError] = useState('')
  const { ask, confirmation } = useConfirmation()
  const audio = file.kind.startsWith('audio/')
  useEffect(
    () => () => {
      if (src) URL.revokeObjectURL(src)
    },
    [src],
  )
  async function open() {
    try {
      const r = await request<{ base64: string; kind: string }>('media/' + file.id, token)
      const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0))
      const url = URL.createObjectURL(
        new Blob([bytes], { type: audio ? r.kind : 'application/octet-stream' }),
      )
      if (audio) setSrc(url)
      else {
        const link = document.createElement('a')
        link.href = url
        link.download = file.filename
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 3000)
      }
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <div className="asset">
      {confirmation}
      <div className="flex">
        <button type="button" onClick={open} className="text-action">
          {audio ? <Play size={14} /> : <Download size={14} />}
          {file.filename}
        </button>
        <small>{Math.ceil(file.bytes / 1024)} KB</small>
        {admin && (
          <button
            type="button"
            className="icon"
            aria-label="Delete file"
            onClick={async () => {
              if (
                await ask({
                  title: 'Delete file?',
                  description: 'Permanently delete ' + file.filename + '? This cannot be undone.',
                  action: 'Delete file',
                  destructive: true,
                })
              )
                try {
                  await send({ action: 'deleteFile', id: file.id })
                } catch (err) {
                  setError((err as Error).message)
                }
            }}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      {src && <audio aria-label="Call recording" autoPlay controls src={src} />}
      {file.expires && <small>Expires {stamp(file.expires)}</small>}
      {error && <div role="alert">{error}</div>}
    </div>
  )
}
