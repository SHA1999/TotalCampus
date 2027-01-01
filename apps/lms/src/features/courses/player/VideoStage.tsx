import { useEffect, useRef, useState } from 'react'
import { MessageCircleQuestion } from 'lucide-react'
import { OutsideLink } from '../../shared/LessonText'
import { Captions } from '../../shared/Captions'
import { Pending } from '../../shared/Frame'
import { youtubeId } from '../../library/labels'
import { QuestionCard, type Answer, type Asked } from './QuestionCard'
import { useFile } from './useFile'
import { useYoutube, youtubeSrc } from './youtube'

export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export type VideoProps = {
  title: string
  // The stored video, a video that is being uploaded, or the link of one elsewhere.
  fileId: string | null
  local?: string
  link: string
  questions: Asked[]
  answer?: Answer
  // Where to start, in seconds, and the furthest point so far as a percentage.
  place: number
  seen: number
  // Holds the student to what they have not watched yet.
  strict: boolean
  keep: (place: number, percent: number) => void
  ended: () => void
}
type Controls = { play: () => void; pause: () => void; seek: (seconds: number) => void }

export function VideoStage(props: VideoProps) {
  const { fileId, local, link, title } = props
  const file = useFile(local ? null : fileId)
  const src = local ?? file.src
  if (fileId || local)
    return src ? (
      <Watch {...props} src={src} captions={local ? undefined : file.captions} />
    ) : (
      <Pending error={file.error} reload={file.reload} label={title} />
    )
  const video = youtubeId(link)
  if (video) return <Watch {...props} youtube={video} />
  return (
    <div className="course-outside">
      <p>This video plays on another website.</p>
      <OutsideLink href={link} label="Open the video" />
      <AllQuestions {...props} />
    </div>
  )
}

function Watch(props: VideoProps & { src?: string; captions?: string; youtube?: string }) {
  const { title, questions, answer, strict, keep, ended, src, captions, youtube } = props
  const controls = useRef<Controls>(null)
  const [asking, setAsking] = useState<string>()
  // A player that never reports its time cannot stop for a question.
  const [silent, setSilent] = useState(false)
  const heard = useRef(false)
  const at = useRef(props.place)
  const length = useRef(0)
  // The furthest second that was really played, kept as a percentage until the length is known.
  const far = useRef<number>(undefined)
  const saved = useRef(props.place)
  const finished = useRef(false)
  const open = questions.filter((q) => !q.done).sort((a, b) => a.at! - b.at!)
  const current = questions.find((q) => q.id === asking)

  const save = () => {
    if (!length.current) return
    saved.current = at.current
    keep(
      Math.floor(at.current),
      Math.min(100, Math.round(((far.current ?? 0) * 100) / length.current)),
    )
  }
  const latest = useRef(save)
  latest.current = save
  useEffect(() => () => latest.current(), [])
  useEffect(() => {
    if (!youtube) return
    const timer = setTimeout(() => setSilent(!heard.current), 10000)
    return () => clearTimeout(timer)
  }, [youtube])

  function tick(time: number, duration: number) {
    if (!duration) return
    heard.current = true
    if (silent) setSilent(false)
    length.current = duration
    far.current ??= Math.max(props.place, (props.seen * duration) / 100)
    if (asking) return
    if (strict && time > far.current + 4) return controls.current?.seek(far.current)
    const due = answer && open.find((q) => time >= q.at!)
    if (due) {
      controls.current?.pause()
      // Skipping ahead lands on the first question that was skipped.
      if (time > due.at! + 2) controls.current?.seek(due.at!)
      at.current = due.at!
      far.current = Math.max(far.current, due.at!)
      if (document.fullscreenElement) void document.exitFullscreen()
      setAsking(due.id)
      return save()
    }
    at.current = time
    far.current = Math.max(far.current, time)
    if (Math.abs(time - saved.current) >= 10) save()
  }
  function end() {
    // A video can report its end more than once.
    if (finished.current || (strict && length.current && (far.current ?? 0) < length.current * 0.9))
      return
    const [left] = answer ? open : []
    if (left) return setAsking(left.id)
    finished.current = true
    if (length.current) far.current = length.current
    save()
    ended()
  }
  function go() {
    const more = open.find((q) => at.current >= q.at!)
    if (more) return setAsking(more.id)
    setAsking(undefined)
    if (length.current && at.current >= length.current - 1) return end()
    controls.current?.play()
  }
  return (
    <>
      <div className="course-video">
        {src ? (
          <Stored {...{ src, captions, title, tick, end, controls, start: props.place }} />
        ) : (
          <Youtube {...{ id: youtube!, title, tick, end, controls, start: props.place }} />
        )}
        {current && (
          <div className="course-video-ask">
            <QuestionCard
              key={current.id}
              question={current}
              answer={answer}
              go={go}
              goLabel="Keep watching"
              focus
            />
          </div>
        )}
      </div>
      {silent ? (
        <AllQuestions {...props} />
      ) : (
        questions.length > 0 && (
          <p className="course-hint">
            <MessageCircleQuestion size={16} aria-hidden />
            {open.length
              ? `The video stops for ${open.length === 1 ? 'a question' : open.length + ' questions'}.`
              : 'You answered every question in this video.'}
          </p>
        )
      )}
    </>
  )
}

type PlayerProps = {
  title: string
  start: number
  tick: (time: number, duration: number) => void
  end: () => void
  controls: React.RefObject<Controls | null>
}
function Stored({
  src,
  captions,
  title,
  start,
  tick,
  end,
  controls,
}: PlayerProps & { src: string; captions?: string }) {
  const [problem, setProblem] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    controls.current = {
      play: () => void video.current?.play().catch(() => {}),
      pause: () => video.current?.pause(),
      seek: (seconds) => void (video.current && (video.current.currentTime = seconds)),
    }
  }, [])
  const read = ({ currentTarget: x }: { currentTarget: HTMLVideoElement }) =>
    tick(x.currentTime, x.duration)
  return (
    <>
      <video
        ref={video}
        src={src}
        controls
        controlsList="nodownload"
        playsInline
        preload="metadata"
        aria-label={title}
        onLoadedMetadata={({ currentTarget: x }) => {
          // Someone who finished starts again.
          if (start < x.duration - 5) x.currentTime = start
        }}
        onTimeUpdate={read}
        onSeeking={read}
        onEnded={end}
        onError={() => setProblem(true)}
      >
        <Captions src={captions} />
      </video>
      {problem && <div role="alert">This video could not be played. Open the page again.</div>}
    </>
  )
}

function Youtube({ id, title, start, tick, end, controls }: PlayerProps & { id: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  // The page is also drawn on the server, which has no address to give the player.
  const [src] = useState(() => youtubeSrc(id, start))
  const length = useRef(0)
  const player = useYoutube(frame, (x) => {
    if (x.duration) length.current = x.duration
    if (x.time !== undefined) tick(x.time, length.current)
    if (x.ended) end()
  })
  useEffect(() => {
    controls.current = player
  }, [])
  return (
    <iframe
      ref={frame}
      src={src}
      title={title}
      allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
      referrerPolicy="strict-origin-when-cross-origin"
    />
  )
}

export function AllQuestions({ questions, answer }: { questions: Asked[]; answer?: Answer }) {
  if (!questions.length) return null
  return (
    <div className="course-questions">
      {questions.map((q) => (
        <QuestionCard key={q.id} question={q} answer={answer} />
      ))}
    </div>
  )
}
