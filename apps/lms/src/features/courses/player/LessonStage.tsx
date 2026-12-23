import dynamic from 'next/dynamic'
import { useState } from 'react'
import type { AskedStep, CoursePart, StepResult } from '@campus/contracts'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { Files } from '../../shared/Files'
import { LessonText, OutsideLink } from '../../shared/LessonText'
import { Listen } from '../../shared/Listen'
import { Prose } from '../../shared/Prose'
import type { Answer } from './QuestionCard'
import { AllQuestions, VideoStage } from './VideoStage'

// Slides can come from a PDF, whose reader needs a browser.
const SlideStage = dynamic(() => import('./SlideStage').then((m) => m.SlideStage), {
  ssr: false,
  loading: () => <LoadingPanel label="slides" />,
})

const questionsOf = (steps: AskedStep[]) => steps.filter((x) => x.kind === 'Question')

// The content of one lesson: a video that stops for questions, slides, or a page to read.
export function LessonStage({
  lesson,
  local,
  pictures,
  strict = false,
  answer,
  keep,
  ended,
  answered,
  endLabel,
}: {
  lesson: Pick<
    CoursePart,
    'title' | 'kind' | 'body' | 'link' | 'files' | 'mediaId' | 'steps' | 'place' | 'seen'
  >
  local?: string
  pictures?: Record<string, string>
  strict?: boolean
  answer?: Answer
  keep: (place: number, percent: number) => void
  ended: () => void
  // Told how many questions are still open.
  answered?: (left: number) => void
  endLabel: string
}) {
  const [steps, setSteps] = useState(lesson.steps)
  const send: Answer | undefined =
    answer &&
    (async (id, choice) => {
      const result: StepResult = await answer(id, choice)
      if (result.right) {
        const next = steps.map((x) =>
          x.id === id && x.kind === 'Question'
            ? { ...x, done: true, answer: choice, why: result.why ?? '' }
            : x,
        )
        setSteps(next)
        answered?.(questionsOf(next).filter((x) => !x.done).length)
      }
      return result
    })
  const inSlides = new Set(steps.flatMap((x) => (x.kind === 'Slide' && x.fileId ? [x.fileId] : [])))
  const extra = lesson.files.filter((x) => x.id !== lesson.mediaId && !inSlides.has(x.id))
  const place = Number(lesson.place) || 0
  if (lesson.kind === 'Page')
    return (
      <div className="course-page">
        <Listen text={lesson.body} />
        <LessonText body={lesson.body} link={lesson.link} files={extra} />
        <AllQuestions questions={questionsOf(steps)} answer={send} />
      </div>
    )
  return (
    <>
      {lesson.kind === 'Video' ? (
        <VideoStage
          title={lesson.title}
          fileId={lesson.mediaId}
          local={local}
          link={lesson.link}
          questions={questionsOf(steps)}
          answer={send}
          place={place}
          seen={lesson.seen}
          strict={strict}
          keep={keep}
          ended={ended}
        />
      ) : (
        <SlideStage
          title={lesson.title}
          mediaId={lesson.mediaId}
          local={local}
          pictures={pictures}
          steps={steps}
          answer={send}
          place={place}
          keep={keep}
          ended={ended}
          endLabel={endLabel}
        />
      )}
      {(lesson.body ||
        extra.length > 0 ||
        (lesson.link && (lesson.mediaId || lesson.kind === 'Slides'))) && (
        <div className="course-notes">
          {lesson.body && <Prose text={lesson.body} />}
          {lesson.link && (lesson.mediaId || lesson.kind === 'Slides') && (
            <OutsideLink href={lesson.link} />
          )}
          <Files files={extra} />
        </div>
      )}
    </>
  )
}
