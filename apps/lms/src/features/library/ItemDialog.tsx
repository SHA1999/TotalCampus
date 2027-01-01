import { useEffect, useRef, useState } from 'react'
import { FileUp, X } from 'lucide-react'
import {
  classOptions,
  fileLimits,
  libraryFiles,
  libraryKinds,
  type LibraryCommand,
  type LibraryItem,
  type LibraryKind,
} from '@campus/contracts'
import { Button, Checkbox, Select, Tabs } from '@campus/ui'
import { request, upload } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { fileSize, useUploads } from '@campus/workspace/features/files/files'
import { ActionDialog, useReport } from '@campus/workspace/features/forms/shared'
import { CaptionsField } from '../shared/Captions'
import { makeCover } from './makeCover'

const names: Record<LibraryKind, string> = {
  Book: 'PDF or EPUB',
  Document: 'PDF, Word, PowerPoint, Excel, text or a picture',
  Video: 'MP4 or WebM',
  Audio: 'MP3 or WAV',
  Article: '',
}
const anySubject = 'any'
const ways = ['Upload a file', 'Use a link'] as const
const ending = (name: string) => name.split('.').at(-1)!.toLowerCase()

export function ItemDialog({
  item,
  close,
  done,
}: {
  item?: LibraryItem
  close: () => void
  done: (id: string) => void
}) {
  const { token } = useWorkspace()
  const { data: subjects } = useReport<{ id: string; name: string }[]>('library/subjects')
  const [kind, setKind] = useState<LibraryKind>(item?.kind ?? 'Book')
  const [way, setWay] = useState<string>(item?.link ? ways[1] : ways[0])
  const [title, setTitle] = useState(item?.title ?? '')
  const [creator, setCreator] = useState(item?.creator ?? '')
  const [subject, setSubject] = useState(item?.subjectId ?? anySubject)
  const [published, setPublished] = useState(item?.published ?? true)
  const uploads = useUploads(item?.file ? [item.file] : [])
  const [file] = uploads.items
  // A cover made from a new file. Nothing is made for a file that is kept.
  const [cover, setCover] = useState<{ id: string; blob: Blob; src: string }>()
  const [making, setMaking] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef<File>(undefined)
  useEffect(() => () => void (cover && URL.revokeObjectURL(cover.src)), [cover])

  const uploading = kind !== 'Article' && way === ways[0]
  const types = libraryFiles[kind]

  function clear() {
    latest.current = undefined
    uploads.items.forEach((x) => uploads.remove(x.id))
    setCover(undefined)
    setMaking(false)
  }
  async function choose(chosen?: File) {
    if (!chosen) return
    clear()
    latest.current = chosen
    uploads.add([chosen], fileLimits.staff)
    if (chosen.size > fileLimits.staff) return
    setMaking(true)
    const made = await makeCover(chosen)
    // Another file was chosen in the meantime.
    if (latest.current !== chosen) return
    const name = chosen.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
    setTitle((old) => old || (made.title || name).slice(0, 160))
    setCreator((old) => old || made.creator.slice(0, 120))
    if (made.cover)
      setCover({
        id: crypto.randomUUID(),
        blob: made.cover,
        src: URL.createObjectURL(made.cover),
      })
    setMaking(false)
  }
  return (
    <ActionDialog
      title={item ? 'Edit library item' : 'Add to library'}
      action={item ? 'Save item' : 'Add item'}
      size="wide"
      close={close}
      disabled={uploading && (uploads.busy || making)}
      submit={async (form, id) => {
        const text = (name: string) => String(form.get(name) ?? '').trim()
        const [firstGrade, lastGrade] = [Number(text('first')), Number(text('last'))]
        if (firstGrade > lastGrade) throw Error('The first class must not be above the last one.')
        if (uploading && !file) throw Error('Choose a file to upload.')
        if (uploading && !types.includes(ending(file.name)))
          throw Error(`Choose a ${names[kind]} file for this type.`)
        const link = kind !== 'Article' && !uploading ? text('link') : ''
        if (link && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(link))
          throw Error('Paste a full link that starts with https://')
        const kept = uploading && file.id === item?.file?.id
        if (uploading && cover)
          await upload(
            new File([cover.blob], 'Cover.jpg'),
            token,
            cover.id,
            () => {},
            new AbortController().signal,
          )
        const body: LibraryCommand = {
          id: item?.id ?? id,
          kind,
          title: title.trim(),
          creator: creator.trim(),
          summary: text('summary'),
          subjectId: subject === anySubject ? null : subject,
          firstGrade,
          lastGrade,
          fileId: uploading ? file.id : null,
          link,
          body: kind === 'Article' ? text('body') : '',
          coverId: kept ? (item?.coverId ?? null) : uploading ? (cover?.id ?? null) : null,
          published,
          version: item?.version ?? 0,
        }
        await request('library', token, body)
        done(body.id)
      }}
    >
      <label>
        Type
        <Select
          label="Type"
          value={kind}
          onChange={(value) => setKind(value as LibraryKind)}
          options={libraryKinds}
        />
      </label>
      <label>
        Subject
        <Select
          label="Subject"
          value={subject}
          onChange={setSubject}
          options={[
            { value: anySubject, label: 'No subject' },
            ...(subjects ?? []).map((x) => ({ value: x.id, label: x.name })),
            // A subject that is no longer taught stays on its old items.
            ...(item?.subjectId && subjects && !subjects.some((x) => x.id === item.subjectId)
              ? [{ value: item.subjectId, label: item.subject ?? 'Earlier subject' }]
              : []),
          ]}
        />
      </label>
      {kind !== 'Article' && (
        <div className="full lms-add-source" role="group" aria-label="Where it comes from">
          <Tabs values={ways} value={way} select={setWay} />
          {uploading ? (
            <div
              className="lms-drop"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault()
                void choose(event.dataTransfer.files[0])
              }}
            >
              {cover ? (
                <img src={cover.src} alt="Cover of the chosen file" />
              ) : (
                <FileUp size={22} />
              )}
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
                      <small>{making ? 'Making the cover…' : fileSize(file.bytes)}</small>
                    )}
                  </>
                ) : (
                  <>
                    <span>Drop a file here</span>
                    <small>
                      {names[kind]}, up to {fileSize(fileLimits.staff)}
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
                  onClick={clear}
                >
                  <X size={16} />
                </button>
              )}
              <input
                ref={input}
                type="file"
                hidden
                accept={types.map((x) => '.' + x).join()}
                aria-label="File"
                onChange={(event) => {
                  void choose(event.target.files?.[0])
                  event.target.value = ''
                }}
              />
            </div>
          ) : (
            <label>
              Link
              <input
                name="link"
                required
                maxLength={500}
                defaultValue={item?.link}
                placeholder="https://"
              />
              <small>
                {kind === 'Video'
                  ? 'A YouTube video plays inside the library. Other links open in a new tab.'
                  : 'The link opens in a new tab.'}
              </small>
            </label>
          )}
          {uploading && kind === 'Video' && <CaptionsField file={file} />}
        </div>
      )}
      <label>
        Title
        <input
          name="title"
          required
          minLength={2}
          maxLength={160}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      {kind === 'Article' && (
        <label className="full">
          Text
          <textarea name="body" rows={12} required maxLength={50000} defaultValue={item?.body} />
        </label>
      )}
      <label>
        Author (optional)
        <input
          name="creator"
          maxLength={120}
          value={creator}
          onChange={(event) => setCreator(event.target.value)}
        />
      </label>
      <label>
        From class
        <Select
          name="first"
          label="From class"
          defaultValue={String(item?.firstGrade ?? 1)}
          options={classOptions}
        />
      </label>
      <label>
        To class
        <Select
          name="last"
          label="To class"
          defaultValue={String(item?.lastGrade ?? 12)}
          options={classOptions}
        />
      </label>
      <label className="full">
        About (optional)
        <textarea name="summary" rows={3} maxLength={2000} defaultValue={item?.summary} />
      </label>
      <label className="full check">
        <Checkbox checked={published} onCheckedChange={(x) => setPublished(x === true)} />
        Show this to students
      </label>
    </ActionDialog>
  )
}
