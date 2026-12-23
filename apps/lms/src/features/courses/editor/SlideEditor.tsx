import { useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CopyPlus,
  ImagePlus,
  MessageCircleQuestion,
  Plus,
  Trash2,
} from 'lucide-react'
import { fileLimits, slideLooks, type LessonStep, type Slide } from '@campus/contracts'
import { Button } from '@campus/ui'
import type { useUploads } from '@campus/workspace/features/files/files'
import { SlideFace } from '../player/SlideFace'
import { newQuestion, StepQuestionFields } from './StepQuestionFields'

export const newSlide = (look: Slide['look'] = 'Plain'): Slide => ({
  id: crypto.randomUUID(),
  kind: 'Slide',
  title: '',
  body: '',
  fileId: null,
  look,
})

// Slides on the left, the chosen one on the right, shown as students will see it.
export function SlideEditor({
  steps,
  change,
  pictures,
  local,
  addPicture,
}: {
  steps: LessonStep[]
  change: (steps: LessonStep[]) => void
  pictures: ReturnType<typeof useUploads>
  // Addresses of the pictures chosen just now, by file ID.
  local: Record<string, string>
  addPicture: (file: File) => string | undefined
}) {
  const [chosen, setChosen] = useState(steps[0]?.id)
  const input = useRef<HTMLInputElement>(null)
  const at = Math.max(
    0,
    steps.findIndex((x) => x.id === chosen),
  )
  const step = steps[at]
  const edit = (fields: object) =>
    change(steps.map((x) => (x.id === step.id ? ({ ...x, ...fields } as LessonStep) : x)))
  const insert = (next: LessonStep) => {
    change([...steps.slice(0, at + 1), next, ...steps.slice(at + 1)])
    setChosen(next.id)
  }
  const move = (by: number) => {
    const list = [...steps]
    list.splice(at + by, 0, ...list.splice(at, 1))
    change(list)
  }
  const picture =
    step?.kind === 'Slide' ? pictures.items.find((x) => x.id === step.fileId) : undefined
  const full = steps.length >= 80
  return (
    <div className="full slide-editor">
      <div className="slide-strip">
        <ol aria-label="Slides">
          {steps.map((x, i) => (
            <li key={x.id}>
              <button
                type="button"
                aria-current={x.id === step?.id ? 'true' : undefined}
                aria-label={`${x.kind === 'Slide' ? 'Slide' : 'Question'} ${i + 1}: ${
                  (x.kind === 'Slide' ? x.title || x.body.slice(0, 40) : x.prompt) || 'empty'
                }`}
                onClick={() => setChosen(x.id)}
              >
                <small>{i + 1}</small>
                {x.kind === 'Slide' ? (
                  <span className="slide-mini" aria-hidden>
                    <SlideFace slide={x} picture={x.fileId ? local[x.fileId] : undefined} />
                  </span>
                ) : (
                  <span className="slide-mini" data-question aria-hidden>
                    <MessageCircleQuestion size={18} />
                    <span>{x.prompt || 'Question'}</span>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ol>
        <div className="slide-add">
          <Button
            type="button"
            variant="secondary"
            disabled={full}
            onClick={() => insert(newSlide(step?.kind === 'Slide' ? step.look : undefined))}
          >
            <Plus size={15} /> Slide
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={full}
            onClick={() => insert(newQuestion(null))}
          >
            <MessageCircleQuestion size={15} /> Question
          </Button>
        </div>
      </div>
      {step && (
        <div
          className="slide-form"
          key={step.id}
          role="group"
          aria-label={`${step.kind === 'Slide' ? 'Slide' : 'Question'} ${at + 1}`}
        >
          <div className="lms-builder-top">
            <strong>
              {step.kind === 'Slide' ? 'Slide' : 'Question'} {at + 1} of {steps.length}
            </strong>
            <button
              type="button"
              className="icon"
              aria-label="Move earlier"
              disabled={!at}
              onClick={() => move(-1)}
            >
              <ArrowUp size={16} />
            </button>
            <button
              type="button"
              className="icon"
              aria-label="Move later"
              disabled={at === steps.length - 1}
              onClick={() => move(1)}
            >
              <ArrowDown size={16} />
            </button>
            <button
              type="button"
              className="icon"
              aria-label="Copy"
              disabled={full}
              onClick={() => insert({ ...step, id: crypto.randomUUID() })}
            >
              <CopyPlus size={16} />
            </button>
            <button
              type="button"
              className="icon"
              aria-label="Remove"
              disabled={steps.length === 1}
              onClick={() => {
                change(steps.filter((x) => x.id !== step.id))
                setChosen((steps[at + 1] ?? steps[at - 1]).id)
              }}
            >
              <Trash2 size={16} />
            </button>
          </div>
          {step.kind === 'Question' ? (
            <StepQuestionFields question={step} change={edit} />
          ) : (
            <>
              <SlideFace slide={step} picture={step.fileId ? local[step.fileId] : undefined} />
              <label>
                Slide title
                <input
                  maxLength={120}
                  value={step.title}
                  onChange={(event) => edit({ title: event.target.value })}
                />
              </label>
              <label>
                Slide text
                <textarea
                  rows={5}
                  maxLength={1500}
                  value={step.body}
                  placeholder="Start a line with a dash to make a list."
                  onChange={(event) => edit({ body: event.target.value })}
                />
              </label>
              <div className="slide-tools">
                <div role="radiogroup" aria-label="Slide colour" className="slide-looks">
                  {slideLooks.map((look) => (
                    <label key={look} data-look={look}>
                      <input
                        type="radio"
                        name={'look-' + step.id}
                        checked={step.look === look}
                        onChange={() => edit({ look })}
                      />
                      {look}
                    </label>
                  ))}
                </div>
                <Button type="button" variant="secondary" onClick={() => input.current?.click()}>
                  <ImagePlus size={16} /> {step.fileId ? 'Change picture' : 'Add picture'}
                </Button>
                {step.fileId && (
                  <button
                    type="button"
                    className="text-action"
                    onClick={() => edit({ fileId: null })}
                  >
                    Remove picture
                  </button>
                )}
                {picture?.problem ? (
                  <small role="alert">{picture.problem}</small>
                ) : (
                  picture &&
                  picture.done < 1 && (
                    <progress value={picture.done} max={1} aria-label="Uploading the picture" />
                  )
                )}
                <input
                  ref={input}
                  type="file"
                  hidden
                  accept=".jpg,.jpeg,.png"
                  aria-label="Slide picture"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    const fileId = file && file.size <= fileLimits.staff && addPicture(file)
                    if (fileId) edit({ fileId })
                    event.target.value = ''
                  }}
                />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
