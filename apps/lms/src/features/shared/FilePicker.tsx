import { useEffect, useRef, useState } from 'react'
import { FileUp, X } from 'lucide-react'
import { fileLimits, filesPerPlace, fileTypes, type FileRef } from '@campus/contracts'
import { Button } from '@campus/ui'
import { upload } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { fileSize } from './Files'

type Item = Pick<FileRef, 'id' | 'name' | 'bytes'> & { done: number; problem?: string }

// Uploads start as soon as files are chosen. The form saves once `busy` is false.
export function useUploads(saved: FileRef[] = []) {
  const { token } = useWorkspace()
  const [items, setItems] = useState<Item[]>(() => saved.map((x) => ({ ...x, done: 1 })))
  const running = useRef(new Map<string, AbortController>())
  useEffect(() => {
    const uploads = running.current
    return () => uploads.forEach((x) => x.abort())
  }, [])
  const change = (id: string, fields: Partial<Item>) =>
    setItems((list) => list.map((x) => (x.id === id ? { ...x, ...fields } : x)))
  function add(files: File[], limit: number) {
    for (const file of files.slice(0, filesPerPlace - items.length)) {
      const id = crypto.randomUUID()
      const item = { id, name: file.name, bytes: file.size, done: 0 }
      const problem =
        file.size > limit
          ? `This file is larger than ${fileSize(limit)}.`
          : file.size
            ? undefined
            : 'This file is empty.'
      setItems((list) => [...list, { ...item, problem }])
      if (problem) continue
      const controller = new AbortController()
      running.current.set(id, controller)
      upload(file, token, id, (done) => change(id, { done }), controller.signal)
        .catch((err) => {
          if (!controller.signal.aborted) change(id, { problem: (err as Error).message })
        })
        .finally(() => running.current.delete(id))
    }
  }
  function remove(id: string) {
    running.current.get(id)?.abort()
    setItems((list) => list.filter((x) => x.id !== id))
  }
  return {
    items,
    add,
    remove,
    ids: items.map((x) => x.id),
    busy: items.some((x) => x.done < 1 || x.problem),
  }
}

const accept = Object.keys(fileTypes)
  .map((x) => '.' + x)
  .join()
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
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
