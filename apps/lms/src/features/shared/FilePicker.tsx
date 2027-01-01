import { useRef } from 'react'
import { FileUp, X } from 'lucide-react'
import { fileLimits, filesPerPlace } from '@campus/contracts'
import { Button } from '@campus/ui'
import { CaptionsField } from './Captions'
import { accept, fileSize, useUploads } from '@campus/workspace/features/files/files'

export { useUploads }
export function FilePicker({
  uploads: { items, add, remove },
  limit,
}: {
  uploads: ReturnType<typeof useUploads>
  limit: keyof typeof fileLimits
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="full lms-picker" role="group" aria-label="Files">
      <div className="lms-picker-top">
        <span>
          Files (optional)
          <small>
            PDF, image, video, audio or Office files, up to {fileSize(fileLimits[limit])} each
          </small>
        </span>
        <Button
          type="button"
          variant="secondary"
          disabled={items.length >= filesPerPlace}
          onClick={() => input.current?.click()}
        >
          <FileUp size={16} /> Add files
        </Button>
        <input
          ref={input}
          type="file"
          hidden
          multiple
          accept={accept}
          aria-label="Choose files"
          onChange={(event) => {
            add([...(event.target.files ?? [])], fileLimits[limit])
            event.target.value = ''
          }}
        />
      </div>
      {items.length > 0 && (
        <ul>
          {items.map((x) => (
            <li key={x.id}>
              <div>
                <span>{x.name}</span>
                {x.problem ? (
                  <small role="alert" className="lms-problem">
                    {x.problem}
                  </small>
                ) : x.done < 1 ? (
                  <progress value={x.done} max={1} aria-label={'Uploading ' + x.name} />
                ) : (
                  <small>{fileSize(x.bytes)}</small>
                )}
              </div>
              <button
                type="button"
                className="icon"
                aria-label={'Remove ' + x.name}
                onClick={() => remove(x.id)}
              >
                <X size={16} />
              </button>
              {limit === 'staff' && <CaptionsField file={x} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
