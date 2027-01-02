import { useRef, useState } from 'react'
import { Captions as Mark, X } from 'lucide-react'
import {
  captionsLimit,
  type CaptionsCommand,
  type FileAddress,
  type FileRef,
} from '@campus/contracts'
import { Button } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'

// Inside a video player, whose own menu turns the captions on.
export const Captions = ({ src }: { src?: string }) =>
  src ? <track kind="captions" label="Captions" src={src} /> : null

const video = /\.(mp4|webm)$/i

// The captions of a video that has finished uploading. They belong to the video, so they are saved at
// once and stay with it wherever it is shown.
export function CaptionsField({
  file,
}: {
  file?: Pick<FileRef, 'id' | 'name'> & { done: number; problem?: string }
}) {
  return file && video.test(file.name) && file.done === 1 && !file.problem ? (
    <Field key={file.id} id={file.id} of={file.name} />
  ) : null
}

// Windows programs often save subtitles as UTF-16. Anything else that is not UTF-8 would show wrong letters.
async function textOf(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const wide = { '255,254': 'utf-16le', '254,255': 'utf-16be' }[bytes.slice(0, 2).join()]
  try {
    return new TextDecoder(wide ?? 'utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw Error('This file could not be read. Save it again as UTF-8 text.')
  }
}

function Field({ id, of }: { id: string; of: string }) {
  const { token } = useWorkspace()
  const { data, error, reload } = useQuery<FileAddress>('learning/files/' + id)
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  async function change(work: () => Promise<unknown>) {
    if (busy) return
    setProblem('')
    setBusy(true)
    try {
      await work()
      await reload()
    } catch (err) {
      setProblem((err as Error).message)
    }
    setBusy(false)
  }
  const name = data?.captions?.name
  return (
    <div className="full lms-captions" role="group" aria-label={'Captions of ' + of}>
      <Mark size={18} aria-hidden />
      <div>
        <span>Captions (optional)</span>
        <small role="status">
          {busy ? 'Saving…' : (name ?? 'A .vtt or .srt file, for those who cannot hear the video')}
        </small>
        {(problem || error) && (
          <small role="alert" className="lms-problem">
            {problem || error}
          </small>
        )}
      </div>
      <Button
        ref={button}
        type="button"
        variant="secondary"
        disabled={!data}
        onClick={() => input.current?.click()}
      >
        {name ? 'Replace captions' : 'Add captions'}
      </Button>
      {name && (
        <button
          type="button"
          className="icon"
          aria-label="Remove captions"
          onClick={() => {
            button.current?.focus()
            void change(() => request(`learning/files/${id}/captions/remove`, token, {}))
          }}
        >
          <X size={16} />
        </button>
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept=".vtt,.srt"
        aria-label="Captions file"
        onChange={(event) => {
          const chosen = event.target.files?.[0]
          event.target.value = ''
          if (!chosen) return
          void change(async () => {
            if (chosen.size > captionsLimit) throw Error('A captions file can be up to 500 KB.')
            const body: CaptionsCommand = { name: chosen.name, text: await textOf(chosen) }
            await request(`learning/files/${id}/captions`, token, body)
          })
        }}
      />
    </div>
  )
}
