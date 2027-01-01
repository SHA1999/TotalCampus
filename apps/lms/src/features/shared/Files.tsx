import { FileAudio, FileText, FileVideo, Image as Picture } from 'lucide-react'
import type { FileRef } from '@campus/contracts'
import { fileSize, useOpenFile } from '@campus/workspace/features/files/files'
import { Captions } from './Captions'

const icons = { video: FileVideo, audio: FileAudio, image: Picture }

// Videos, sound and pictures open under their name. Other files open in a new tab or download.
export function Files({ files }: { files: FileRef[] }) {
  const { shown, open, problem, setProblem } = useOpenFile()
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
                  >
                    <Captions src={shown.captions} />
                  </video>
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
