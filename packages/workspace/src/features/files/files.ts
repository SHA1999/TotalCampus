import { useEffect, useRef, useState } from 'react'
import { filesPerPlace, fileTypes, type FileAddress, type FileRef } from '@campus/contracts'
import { apiUrl, openOutside, request, upload, type Source } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'

export const fileSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? Math.max(1, Math.round(bytes / 1024)) + ' KB'
    : Math.round(bytes / 1024 / 1024) + ' MB'
export const accept = Object.keys(fileTypes)
  .map((x) => '.' + x)
  .join()

type Item = Pick<FileRef, 'id' | 'name' | 'bytes'> & { done: number; problem?: string }

// Uploads start as soon as files are chosen. The form saves once `busy` is false.
export function useUploads(saved: FileRef[] = [], most: number = filesPerPlace) {
  const { token } = useWorkspace()
  const [items, setItems] = useState<Item[]>(() => saved.map((x) => ({ ...x, done: 1 })))
  const running = useRef(new Map<string, AbortController>())
  useEffect(() => {
    const uploads = running.current
    return () => uploads.forEach((x) => x.abort())
  }, [])
  const change = (id: string, fields: Partial<Item>) =>
    setItems((list) => list.map((x) => (x.id === id ? { ...x, ...fields } : x)))
  // Returns the ID of each file it accepted, in order.
  function add(files: Source[], limit: number) {
    const added: string[] = []
    for (const file of files.slice(0, most - items.length)) {
      const id = crypto.randomUUID()
      added.push(id)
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
    return added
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

// Videos, sound and pictures are shown in place. Other files open in a new tab or download.
export function useOpenFile() {
  const { token } = useWorkspace()
  const [shown, setShown] = useState<FileRef & { src: string; captions?: string }>()
  const [problem, setProblem] = useState('')
  async function open(file: FileRef) {
    setProblem('')
    if (shown?.id === file.id) return setShown(undefined)
    const media = /^(video|audio|image)\//.test(file.kind)
    const download = /^application\/(vnd|epub)/.test(file.kind)
    const outside = openOutside()
    // Browsers allow a new tab only directly after the click.
    const tab = media || download || outside ? null : window.open('', '_blank')
    if (tab) tab.opener = null
    try {
      const { path, captions } = await request<FileAddress>('learning/files/' + file.id, token)
      const src = apiUrl(path)
      if (media) setShown({ ...file, src, captions: captions ? apiUrl(captions.path) : undefined })
      else if (outside) outside(src)
      else if (tab) tab.location.replace(src)
      else window.location.assign(src)
    } catch (err) {
      tab?.close()
      setProblem((err as Error).message)
    }
  }
  return { shown, open, problem, setProblem }
}
