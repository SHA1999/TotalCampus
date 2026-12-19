import { useState } from 'react'
import { FileAudio, FileText, FileVideo, Image as Picture } from 'lucide-react'
import type { FileRef } from '@campus/contracts'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

export const fileSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? Math.max(1, Math.round(bytes / 1024)) + ' KB'
    : Math.round(bytes / 1024 / 1024) + ' MB'
const icons = { video: FileVideo, audio: FileAudio, image: Picture }

// Videos, sound and pictures open under their name. Other files open in a new tab or download.
export function Files({ files }: { files: FileRef[] }) {
  const { token } = useWorkspace()
  const [shown, setShown] = useState<FileRef & { src: string }>()
  const [problem, setProblem] = useState('')
  async function open(file: FileRef) {
    setProblem('')
    if (shown?.id === file.id) return setShown(undefined)
    const media = /^(video|audio|image)\//.test(file.kind)
    const download = file.kind.startsWith('application/vnd')
    // Browsers allow a new tab only directly after the click.
    const tab = media || download ? null : window.open('', '_blank')
    if (tab) tab.opener = null
    try {
      const { path } = await request<{ path: string }>('learning/files/' + file.id, token)
      const src = '/api/' + path
      if (media) setShown({ ...file, src })
      else if (tab) tab.location.replace(src)
      else window.location.assign(src)
    } catch (err) {
      tab?.close()
      setProblem((err as Error).message)
    }
  }
  if (!files.length) return null
  return (
    <div className="lms-files">
      <ul aria-label="Files">
        {files.map((file) => {
          const Icon = icons[file.kind.split('/')[0] as keyof typeof icons] ?? FileText
          return (
            <li key={file.id}>
              <button
                type="button"
                aria-expanded={
                  /^(video|audio|image)\//.test(file.kind) ? shown?.id === file.id : undefined
                }
                onClick={() => void open(file)}
              >
                <Icon size={16} aria-hidden />
                <span>{file.name}</span>
                <small>{fileSize(file.bytes)}</small>
              </button>
              {shown?.id === file.id &&
                (file.kind.startsWith('video/') ? (
                  <video
                    src={shown.src}
                    controls
                    autoPlay
                    playsInline
                    aria-label={file.name}
                    onError={() => setProblem('This video cannot play here. Open the page again.')}
                  />
                ) : file.kind.startsWith('audio/') ? (
                  <audio src={shown.src} controls autoPlay aria-label={file.name} />
                ) : (
                  <img src={shown.src} alt={file.name} />
                ))}
            </li>
          )
        })}
      </ul>
      {problem && <div role="alert">{problem}</div>}
    </div>
  )
}
