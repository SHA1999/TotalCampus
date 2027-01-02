import { useRef } from 'react'
import { FileUp, X } from 'lucide-react'
import { fileLimits } from '@campus/contracts'
import { Button } from '@campus/ui'
import { fileSize, type useUploads } from '@campus/workspace/features/files/files'
import { CaptionsField } from '../../shared/Captions'

// One large file: the video of a lesson, or the PDF that holds its slides.
export function MediaDrop({
  uploads,
  types,
  words,
  chosen,
}: {
  uploads: ReturnType<typeof useUploads>
  types: string[]
  words: string
  chosen: (file: File | undefined) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [file] = uploads.items
  function choose(next?: File) {
    if (!next) return
    uploads.items.forEach((x) => uploads.remove(x.id))
    uploads.add([next], fileLimits.staff)
    chosen(next)
  }
  return (
    <>
      <div
        className="full lms-drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          choose(event.dataTransfer.files[0])
        }}
      >
        <FileUp size={22} aria-hidden />
        <div>
          {file ? (
            <>
              <span>{file.name}</span>
              {file.problem ? (
                <small role="alert" className="lms-problem">
                  {file.problem}
                </small>
              ) : file.done < 1 ? (
                <progress value={file.done} max={1} aria-label={'Uploading ' + file.name} />
              ) : (
                <small>{fileSize(file.bytes)}</small>
              )}
            </>
          ) : (
            <>
              <span>Drop a file here</span>
              <small>
                {words}, up to {fileSize(fileLimits.staff)}
              </small>
            </>
          )}
        </div>
        <Button type="button" variant="secondary" onClick={() => input.current?.click()}>
          {file ? 'Replace' : 'Choose file'}
        </Button>
        {file && (
          <button
            type="button"
            className="icon"
            aria-label={'Remove ' + file.name}
            onClick={() => {
              uploads.remove(file.id)
              chosen(undefined)
            }}
          >
            <X size={16} />
          </button>
        )}
        <input
          ref={input}
          type="file"
          hidden
          accept={types.map((x) => '.' + x).join()}
          aria-label={words}
          onChange={(event) => {
            choose(event.target.files?.[0])
            event.target.value = ''
          }}
        />
      </div>
      <CaptionsField file={file} />
    </>
  )
}
