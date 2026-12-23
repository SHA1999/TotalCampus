import { useRef, useState } from 'react'
import type { CoursePart, LessonStep } from '@campus/contracts'
import { Button, Dialog } from '@campus/ui'
import { LessonStage } from './player/LessonStage'

type Content = Pick<CoursePart, 'title' | 'kind' | 'body' | 'link' | 'files' | 'mediaId'> & {
  steps: LessonStep[]
}
// Plays a lesson the way a student gets it. Nothing is saved.
export function LessonPreview({
  lesson,
  local,
  pictures,
  close,
}: {
  lesson: Content
  // Files chosen just now, which may still be uploading.
  local?: string
  pictures?: Record<string, string>
  close: () => void
}) {
  const [ended, setEnded] = useState(false)
  const [round, setRound] = useState(0)
  const answers = useRef(lesson.steps)
  return (
    <Dialog size="large" title={lesson.title} close={close}>
      <div className="lms-dialog course-preview">
        <p className="finance-copy">This is what students see. Your answers are not saved.</p>
        <LessonStage
          key={round}
          local={local}
          pictures={pictures}
          lesson={{
            ...lesson,
            place: '',
            seen: 0,
            steps: lesson.steps.map((x) =>
              x.kind === 'Slide' ? x : { ...x, answer: null, why: undefined, done: false },
            ),
          }}
          answer={async (id, choice) => {
            const q = answers.current.find((x) => x.id === id)
            return q?.kind === 'Question' && q.answer === choice
              ? { right: true, answer: choice, why: q.why }
              : { right: false }
          }}
          keep={() => {}}
          ended={() => setEnded(true)}
          endLabel="Finish"
        />
        {ended && (
          <div className="course-preview-end" role="status">
            <span>The lesson counts as finished here.</span>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setEnded(false)
                setRound(round + 1)
              }}
            >
              Play again
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  )
}
