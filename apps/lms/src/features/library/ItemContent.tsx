import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'
import { Download, Headphones } from 'lucide-react'
import type { FileRef, LibraryItem } from '@campus/contracts'
import { fileSize } from '@campus/workspace/features/files/files'
import { useReport } from '@campus/workspace/features/forms/shared'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { Pending } from '../shared/Frame'
import { OutsideLink } from '../shared/LessonText'
import { Listen } from '../shared/Listen'
import { Prose } from '../shared/Prose'
import { youtubeId } from './labels'
import { usePlace, type Keep } from './usePlace'

const loading = () => <LoadingPanel label="reader" />
// Both readers need a browser, and nobody downloads them before opening a book.
const PdfReader = dynamic(() => import('./PdfReader').then((m) => m.PdfReader), {
  ssr: false,
  loading,
})
const EpubReader = dynamic(() => import('./EpubReader').then((m) => m.EpubReader), {
  ssr: false,
  loading,
})

export function ItemContent({ item }: { item: LibraryItem }) {
  const keep = usePlace(item.id)
  if (item.file) return <Stored item={item} file={item.file} keep={keep} />
  if (item.body)
    return (
      <article className="panel lms-article">
        <Listen text={item.body} />
        <Prose text={item.body} />
      </article>
    )
  const video = youtubeId(item.link)
  return video ? (
    <div className="lms-player-frame">
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${video}?rel=0`}
        title={item.title}
        allow="fullscreen; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  ) : (
    <section className="panel lms-article">
      <p>This opens on another website.</p>
      <OutsideLink href={item.link} />
    </section>
  )
}

function Stored({ item, file, keep }: { item: LibraryItem; file: FileRef; keep: Keep }) {
  const { data, error, reload } = useReport<{ path: string }>('learning/files/' + file.id)
  // A later answer has a new address, which would restart the video or the book.
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (data) setSrc((old) => old || '/api/' + data.path)
  }, [data])
  if (!src) return <Pending error={error} reload={reload} label={item.title} />
  const shared = { src, title: item.title, place: item.place, keep }
  if (file.kind === 'application/pdf') return <PdfReader {...shared} />
  if (file.kind === 'application/epub+zip') return <EpubReader {...shared} />
  if (/^(video|audio)\//.test(file.kind)) return <Player {...shared} kind={file.kind} />
  if (file.kind.startsWith('image/'))
    return <img className="lms-library-picture" src={src} alt={item.title} />
  if (file.kind === 'text/plain') return <TextFile src={src} />
  return (
    <section className="panel lms-article">
      <p>
        {file.name}, {fileSize(file.bytes)}. This type of file opens in its own app.
      </p>
      <a className="lms-link" href={src}>
        <Download size={15} /> Download
      </a>
    </section>
  )
}

function Player({
  src,
  title,
  kind,
  place,
  keep,
}: {
  src: string
  title: string
  kind: string
  place: string
  keep: Keep
}) {
  const [problem, setProblem] = useState(false)
  const noted = useRef(0)
  const save = (player: HTMLMediaElement) => {
    if (!player.duration) return
    noted.current = player.currentTime
    keep(String(Math.floor(player.currentTime)), (player.currentTime * 100) / player.duration)
  }
  const shared = {
    src,
    controls: true,
    preload: 'metadata',
    'aria-label': title,
    onError: () => setProblem(true),
    onLoadedMetadata: ({ currentTarget: x }: { currentTarget: HTMLMediaElement }) => {
      const from = Number(place) || 0
      // Someone who finished starts again.
      if (from < x.duration - 5) x.currentTime = from
      noted.current = from
    },
    onTimeUpdate: ({ currentTarget: x }: { currentTarget: HTMLMediaElement }) => {
      if (Math.abs(x.currentTime - noted.current) >= 10) save(x)
    },
    onPause: ({ currentTarget: x }: { currentTarget: HTMLMediaElement }) => save(x),
  }
  return (
    <>
      {problem && <div role="alert">This could not be played. Open the page again and retry.</div>}
      {kind.startsWith('video/') ? (
        <div className="lms-player-frame">
          <video {...shared} playsInline />
        </div>
      ) : (
        <section className="panel lms-audio">
          <span aria-hidden>
            <Headphones size={30} />
          </span>
          <audio {...shared} />
        </section>
      )}
    </>
  )
}

function TextFile({ src }: { src: string }) {
  const [text, setText] = useState<string>()
  useEffect(() => {
    fetch(src)
      .then((x) => (x.ok ? x.text() : Promise.reject()))
      .then(setText)
      .catch(() => setText('This file could not be opened. Open the page again and retry.'))
  }, [src])
  return text === undefined ? (
    <LoadingPanel label="document" />
  ) : (
    <article className="panel lms-article">
      <Prose text={text} />
    </article>
  )
}
