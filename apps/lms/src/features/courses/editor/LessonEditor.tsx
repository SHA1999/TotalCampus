import { useEffect, useRef, useState } from 'react'
import { Eye, Plus, Trash2 } from 'lucide-react'
import {
  picturesPerLesson,
  fileLimits,
  type CourseLesson,
  type CourseLessonCommand,
  type LessonKind,
  type LessonStep,
  type StepQuestion,
} from '@campus/contracts'
import { Button, Checkbox, Tabs } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { LessonWriter } from '../../ai/LessonWriter'
import { linkInput } from '../../classes/ContentDialogs'
import { youtubeId } from '../../library/labels'
import { FilePicker, useUploads } from '../../shared/FilePicker'
import { lessonNames } from '../labels'
import { LessonPreview } from '../LessonPreview'
import { clock } from '../player/VideoStage'
import { MediaDrop } from './MediaDrop'
import { newSlide, SlideEditor } from './SlideEditor'
import { newQuestion, StepQuestionFields } from './StepQuestionFields'

const videoWays = ['Upload a video', 'Use a link'] as const
const slideWays = ['Make slides', 'Upload a PDF'] as const
const readable = /^https:\/\/[^\s/]+\.[^\s]+$/i
// "2:05" is 125 seconds. A plain number is seconds.
function secondsOf(text: string) {
  const found = /^(?:(\d{1,3}):)?(\d{1,5})$/.exec(text.trim())
  if (!found || (found[1] && Number(found[2]) > 59)) return null
  return Number(found[1] ?? 0) * 60 + Number(found[2])
}

export function LessonEditor({
  unitId,
  kind,
  lesson,
  close,
  done,
}: {
  unitId: string
  kind: LessonKind
  lesson?: CourseLesson
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [published, setPublished] = useState(lesson?.published ?? true)
  const [title, setTitle] = useState(lesson?.title ?? '')
  const [body, setBody] = useState(lesson?.body ?? '')
  const [link, setLink] = useState(lesson?.link ?? '')
  const [minutes, setMinutes] = useState(lesson?.minutes ? String(lesson.minutes) : '')
  const [steps, setSteps] = useState<LessonStep[]>(
    () => lesson?.steps ?? (kind === 'Slides' ? [newSlide('Green')] : []),
  )
  const ways = kind === 'Video' ? videoWays : slideWays
  const [way, setWay] = useState<string>(
    (kind === 'Video' ? lesson && !lesson.mediaId : lesson?.mediaId) ? ways[1] : ways[0],
  )
  const inSlides = new Set(
    (lesson?.steps ?? []).flatMap((x) => (x.kind === 'Slide' && x.fileId ? [x.fileId] : [])),
  )
  const saved = lesson?.files ?? []
  const media = useUploads(saved.filter((x) => x.id === lesson?.mediaId))
  const pictures = useUploads(
    saved.filter((x) => inSlides.has(x.id)),
    picturesPerLesson,
  )
  const extra = useUploads(saved.filter((x) => x.id !== lesson?.mediaId && !inSlides.has(x.id)))
  // Files chosen just now can be shown before they are stored.
  const [local, setLocal] = useState<Record<string, string>>({})
  const [mediaSrc, setMediaSrc] = useState<string>()
  const made = useRef<string[]>([])
  useEffect(() => () => made.current.forEach((x) => URL.revokeObjectURL(x)), [])
  const show = (file: Blob) => {
    const src = URL.createObjectURL(file)
    made.current.push(src)
    return src
  }
  const [previewing, setPreviewing] = useState(false)
  const [problem, setProblem] = useState('')

  const uploading = kind === 'Video' && way === videoWays[0]
  const fromPdf = kind === 'Slides' && way === slideWays[1]
  const usesMedia = uploading || fromPdf
  const drawn = kind === 'Slides' && !fromPdf
  // Slides that are not in use stay in the form, so changing one's mind loses nothing.
  const kept = drawn ? steps : steps.filter((x) => x.kind === 'Question')
  const used = new Set(kept.flatMap((x) => (x.kind === 'Slide' && x.fileId ? [x.fileId] : [])))
  const usedPictures = pictures.items.filter((x) => used.has(x.id))
  const files = [...(usesMedia ? media.items : []), ...(drawn ? usedPictures : []), ...extra.items]
  const mediaId = usesMedia ? (media.items[0]?.id ?? null) : null

  function check() {
    if (kind === 'Video' && !uploading && !readable.test(link.trim()))
      return 'Paste a full video link that starts with https://.'
    if (usesMedia && !mediaId)
      return uploading ? 'Choose a video to upload.' : 'Choose a PDF to upload.'
    for (const [i, x] of kept.entries()) {
      if (x.kind === 'Slide' && !x.title.trim() && !x.body.trim() && !x.fileId)
        return `Slide ${i + 1} is empty. Fill it in or remove it.`
      if (x.kind !== 'Question') continue
      const name = drawn ? `Slide ${i + 1}` : `Question ${i + 1}`
      if (x.prompt.trim().length < 2 || x.options.some((o) => !o.trim()))
        return `${name}: write the question and every option.`
      if (new Set(x.options.map((o) => o.trim())).size < x.options.length)
        return `${name}: each option must be different.`
      if (x.at === -1)
        return `${name}: ${fromPdf ? 'enter the page it follows.' : 'enter a time such as 1:30.'}`
    }
  }
  const setQuestion = (id: string, fields: Partial<StepQuestion>) =>
    setSteps(steps.map((x) => (x.id === id ? ({ ...x, ...fields } as LessonStep) : x)))
  const questions = steps.filter((x) => x.kind === 'Question')

  return (
    <>
      <ActionDialog
        disabled={files.some((x) => x.done < 1 || x.problem)}
        title={`${lesson ? 'Edit' : 'New'} ${lessonNames[kind].toLowerCase()} lesson`}
        action="Save lesson"
        size="large"
        side={
          <>
            <label className="full">
              Minutes to finish (optional)
              <input
                type="number"
                min={1}
                max={600}
                value={minutes}
                onChange={(event) => setMinutes(event.target.value)}
              />
            </label>
            {kind === 'Page' && (
              <label className="full">
                Page link (optional)
                <input
                  value={link}
                  onChange={(event) => setLink(event.target.value)}
                  {...linkInput}
                />
              </label>
            )}
            <FilePicker uploads={extra} limit="staff" />
            <label className="full check">
              <Checkbox
                checked={published}
                onCheckedChange={(value) => setPublished(value === true)}
              />
              Show this lesson to students
            </label>
            <div className="full">
              <Button
                type="button"
                variant="secondary"
                className="course-button"
                onClick={() => {
                  const wrong = check()
                  setProblem(wrong ?? '')
                  if (!wrong) setPreviewing(true)
                }}
              >
                <Eye size={16} /> Preview as a student
              </Button>
              {problem && (
                <small role="alert" className="lms-problem">
                  {problem}
                </small>
              )}
            </div>
          </>
        }
        close={close}
        submit={async (_, id) => {
          const wrong = check()
          if (wrong) throw Error(wrong)
          await request('learning/lessons', token, {
            id: lesson?.id ?? id,
            unitId,
            title,
            body,
            link: kind === 'Page' || (kind === 'Video' && !uploading) ? link.trim() : '',
            files: files.map((x) => x.id),
            published,
            kind,
            minutes: minutes ? Number(minutes) : null,
            mediaId,
            steps: kept,
            version: lesson?.version ?? 0,
          } satisfies CourseLessonCommand)
          done()
        }}
      >
        <label className="full">
          Lesson title
          <input
            required
            minLength={2}
            maxLength={120}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        {kind !== 'Page' && (
          <div className="full course-ways">
            <Tabs values={ways} value={way} select={setWay} />
          </div>
        )}
        {usesMedia && (
          <MediaDrop
            uploads={media}
            types={uploading ? ['mp4', 'webm'] : ['pdf']}
            words={uploading ? 'MP4 or WebM' : 'PDF'}
            chosen={(file) => {
              const src = file && show(file)
              setMediaSrc(src)
              if (!src || !uploading) return
              // The length fills in the minutes.
              const video = document.createElement('video')
              video.preload = 'metadata'
              video.onloadedmetadata = () => {
                if (Number.isFinite(video.duration))
                  setMinutes(String(Math.max(1, Math.round(video.duration / 60))))
              }
              video.src = src
            }}
          />
        )}
        {fromPdf && (
          <p className="full finance-copy">
            Each page becomes a slide. In PowerPoint or Google Slides, save the deck as a PDF first.
          </p>
        )}
        {kind === 'Video' && !uploading && (
          <label className="full">
            Video link
            <input
              value={link}
              required
              onChange={(event) => setLink(event.target.value)}
              {...linkInput}
            />
            <small>
              {!link.trim() || (readable.test(link.trim()) && youtubeId(link.trim()))
                ? 'A YouTube video plays inside the lesson and stops for your questions.'
                : 'This video opens in a new tab, and its questions show below the link.'}
            </small>
          </label>
        )}
        {drawn && (
          <SlideEditor
            steps={steps}
            change={setSteps}
            pictures={pictures}
            local={local}
            addPicture={(file) => {
              const [id] = pictures.add([file], fileLimits.staff)
              if (id) setLocal((old) => ({ ...old, [id]: show(file) }))
              return id
            }}
          />
        )}
        {kind === 'Page' && (
          <LessonWriter unitId={unitId} title={title} body={body} write={setBody} />
        )}
        <label className="full">
          {kind === 'Page' ? 'Lesson text' : 'Notes under the lesson (optional)'}
          <textarea
            className={kind === 'Page' ? 'lms-lesson-text' : undefined}
            rows={kind === 'Page' ? 9 : 3}
            maxLength={20000}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        </label>
        {!drawn && (
          <div className="full lms-builder">
            <div>
              <strong>Questions in this lesson (optional)</strong>
              <p className="finance-copy">
                {kind === 'Video'
                  ? 'The video stops at each time until the student gets the answer right.'
                  : fromPdf
                    ? 'Each question shows after its page. Students go on once they get it right.'
                    : 'They show after the text. Students finish the lesson once they get them right.'}
              </p>
            </div>
            {questions.map((q, i) => (
              <div key={q.id} role="group" aria-label={`Question ${i + 1}`}>
                <div className="lms-builder-top">
                  <strong>Question {i + 1}</strong>
                  {kind !== 'Page' && (
                    <When question={q} page={fromPdf} change={(at) => setQuestion(q.id, { at })} />
                  )}
                  <button
                    type="button"
                    className="icon"
                    aria-label={`Remove question ${i + 1}`}
                    onClick={() => setSteps(steps.filter((x) => x.id !== q.id))}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <StepQuestionFields question={q} change={(fields) => setQuestion(q.id, fields)} />
              </div>
            ))}
            <div>
              <Button
                type="button"
                variant="secondary"
                className="course-button"
                disabled={questions.length === 40}
                onClick={() => setSteps([...steps, newQuestion(kind === 'Page' ? null : -1)])}
              >
                <Plus size={16} /> Add question
              </Button>
            </div>
          </div>
        )}
      </ActionDialog>
      {previewing && (
        <LessonPreview
          close={() => setPreviewing(false)}
          lesson={{
            title: title || 'Preview',
            kind,
            body,
            link: kind === 'Page' || (kind === 'Video' && !uploading) ? link.trim() : '',
            files: saved.filter((x) => files.some((f) => f.id === x.id)),
            mediaId,
            steps: kept,
          }}
          // A video that is stored by now plays from there, with its captions.
          local={usesMedia && !(uploading && media.items[0]?.done === 1) ? mediaSrc : undefined}
          pictures={local}
        />
      )}
    </>
  )
}

// A time such as 1:30 in a video, or a page of a PDF. -1 stands for something that cannot be read yet.
function When({
  question,
  page,
  change,
}: {
  question: StepQuestion
  page: boolean
  change: (at: number) => void
}) {
  const [text, setText] = useState(() =>
    question.at === null || question.at < 0 ? '' : page ? String(question.at) : clock(question.at),
  )
  return (
    <label>
      {page ? 'After page' : 'Stop at'}
      <input
        required
        value={text}
        placeholder={page ? '3' : '1:30'}
        inputMode={page ? 'numeric' : 'text'}
        maxLength={7}
        onChange={(event) => {
          setText(event.target.value)
          const at = page
            ? /^[1-9]\d{0,3}$/.test(event.target.value.trim())
              ? Number(event.target.value)
              : null
            : secondsOf(event.target.value)
          change(at ?? -1)
        }}
      />
    </label>
  )
}
