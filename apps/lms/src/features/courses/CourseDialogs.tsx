import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Plus, ShieldCheck, Sparkles, X } from 'lucide-react'
import {
  classTitle,
  classOptions,
  courseReach,
  type CourseCommand,
  type OpenCourse,
} from '@campus/contracts'
import { Button, Checkbox, DatePicker, Select } from '@campus/ui'
import { request, upload } from '@campus/api-client'
import { academicLabel, day } from '@campus/workspace/lib/format'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { makeCover } from '../library/makeCover'
import { QuizBuilder, useQuestions } from '../work/QuizBuilder'
import { count } from '../shared/time'
import { classRange, sectionLabel } from './labels'

export const fields = (x: OpenCourse): CourseCommand => ({
  id: x.id,
  title: x.title,
  summary: x.summary,
  firstGrade: x.firstGrade,
  lastGrade: x.lastGrade,
  published: x.published,
  questions: x.questions,
  pass: x.pass,
  required: x.required,
  due: x.due,
  sectionIds: x.sectionIds,
  inOrder: x.inOrder,
  category: x.category,
  outcomes: x.outcomes,
  coverId: x.coverId,
  version: x.version,
})

export function CourseDialog({
  course,
  close,
  done,
}: {
  course?: OpenCourse
  close: () => void
  done: (id: string) => void
}) {
  const { token } = useWorkspace()
  const [outcomes, setOutcomes] = useState(() =>
    (course?.outcomes.length ? course.outcomes : ['']).map((text, key) => ({ key, text })),
  )
  const next = useRef(outcomes.length)
  const input = useRef<HTMLInputElement>(null)
  const [cover, setCover] = useState<{ id: string; blob?: Blob; src: string } | null>(
    course?.coverId && course.cover ? { id: course.coverId, src: '/api/' + course.cover } : null,
  )
  const [problem, setProblem] = useState('')
  useEffect(() => () => void (cover?.blob && URL.revokeObjectURL(cover.src)), [cover])
  async function choose(file?: File) {
    if (!file) return
    setProblem('')
    const { cover: blob } = await makeCover(file)
    if (!blob) return setProblem('This picture could not be read. Choose a JPEG or PNG.')
    setCover({ id: crypto.randomUUID(), blob, src: URL.createObjectURL(blob) })
  }
  return (
    <ActionDialog
      title={course ? 'Edit course' : 'New course'}
      action="Save course"
      size="wide"
      close={close}
      submit={async (form, id) => {
        const [firstGrade, lastGrade] = ['first', 'last'].map((x) => Number(form.get(x)))
        if (firstGrade > lastGrade) throw Error('The first class must not be above the last one.')
        // Sections outside the new range of classes can no longer take the course.
        const sectionIds = course?.sectionIds?.filter((x) =>
          course.sections.some((s) => s.id === x && s.grade >= firstGrade && s.grade <= lastGrade),
        )
        if (course?.sectionIds?.length && !sectionIds?.length)
          throw Error('No chosen section is in these classes. Change who the course is for first.')
        if (cover?.blob)
          await upload(
            new File([cover.blob], 'Cover.jpg'),
            token,
            cover.id,
            () => {},
            new AbortController().signal,
          )
        const body: CourseCommand = {
          ...(course
            ? fields(course)
            : { id, questions: [], pass: 60, published: false, version: 0 }),
          title: String(form.get('title')),
          summary: String(form.get('summary')),
          category: String(form.get('category')),
          outcomes: outcomes.map((x) => x.text.trim()).filter(Boolean),
          coverId: cover?.id ?? null,
          firstGrade,
          lastGrade,
          sectionIds: sectionIds ?? null,
        }
        await request('learning/courses', token, body)
        done(body.id)
      }}
    >
      <div className="full course-cover-field">
        <span className="course-cover-pick">
          {cover ? <img src={cover.src} alt="Cover" /> : <ImagePlus size={24} aria-hidden />}
        </span>
        <div>
          <strong>Cover picture (optional)</strong>
          <small>Without one, the course gets a drawn cover with its title.</small>
          <div className="finance-actions">
            <Button type="button" variant="secondary" onClick={() => input.current?.click()}>
              {cover ? 'Change picture' : 'Choose picture'}
            </Button>
            {cover && (
              <Button type="button" variant="secondary" onClick={() => setCover(null)}>
                Remove
              </Button>
            )}
          </div>
          {problem && <small role="alert">{problem}</small>}
          <input
            ref={input}
            type="file"
            hidden
            accept=".jpg,.jpeg,.png"
            aria-label="Cover picture"
            onChange={(event) => {
              void choose(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </div>
      </div>
      <label className="full">
        Course title
        <input name="title" required minLength={2} maxLength={120} defaultValue={course?.title} />
      </label>
      <label className="full">
        Summary (optional)
        <textarea name="summary" rows={3} maxLength={2000} defaultValue={course?.summary} />
      </label>
      <label>
        Category (optional)
        <input
          name="category"
          maxLength={40}
          list="course-categories"
          defaultValue={course?.category}
          placeholder="Safety"
        />
        <datalist id="course-categories">
          {['Safety', 'Digital skills', 'Life skills', 'Health', 'Languages', 'Exam skills'].map(
            (x) => (
              <option key={x} value={x} />
            ),
          )}
        </datalist>
      </label>
      <div className="course-range">
        <label>
          From class
          <Select
            name="first"
            label="From class"
            defaultValue={String(course?.firstGrade ?? 1)}
            options={classOptions}
          />
        </label>
        <label>
          To class
          <Select
            name="last"
            label="To class"
            defaultValue={String(course?.lastGrade ?? 12)}
            options={classOptions}
          />
        </label>
      </div>
      <div
        className="full course-outcome-fields"
        role="group"
        aria-label="What students will learn"
      >
        <strong>What students will learn (optional)</strong>
        {outcomes.map((x, i) => (
          <div key={x.key}>
            <input
              aria-label={`Point ${i + 1}`}
              minLength={2}
              maxLength={160}
              value={x.text}
              placeholder={i ? undefined : 'Spot an unsafe message'}
              onChange={(event) =>
                setOutcomes(
                  outcomes.map((o) => (o.key === x.key ? { ...o, text: event.target.value } : o)),
                )
              }
            />
            <button
              type="button"
              className="icon"
              aria-label={`Remove point ${i + 1}`}
              disabled={outcomes.length === 1}
              onClick={() => setOutcomes(outcomes.filter((o) => o.key !== x.key))}
            >
              <X size={16} />
            </button>
          </div>
        ))}
        {outcomes.length < 8 && (
          <button
            type="button"
            className="text-action"
            onClick={() => setOutcomes([...outcomes, { key: next.current++, text: '' }])}
          >
            <Plus size={14} /> Add a point
          </button>
        )}
      </div>
      {!course && (
        <p className="full finance-copy">
          The course starts as a draft. Add lessons, then publish it as mandatory or optional.
        </p>
      )}
    </ActionDialog>
  )
}

// Decides who gets the course, and whether they must finish it.
export function PublishDialog({
  course,
  close,
  done,
}: {
  course: OpenCourse
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [required, setRequired] = useState(course.required)
  const [inOrder, setInOrder] = useState(course.inOrder)
  const [some, setSome] = useState(!!course.sectionIds)
  const sections = course.sections.filter(
    (x) => x.grade >= course.firstGrade && x.grade <= course.lastGrade,
  )
  // A course can still name sections of an earlier year.
  const [chosen, setChosen] = useState(() =>
    sections.map((x) => x.id).filter((x) => course.sectionIds?.includes(x)),
  )
  const reach = courseReach(course, some ? chosen : null)
  const kinds = [
    {
      value: true,
      icon: ShieldCheck,
      name: 'Mandatory',
      about: 'Every student gets it and must finish it. You see who is behind.',
    },
    {
      value: false,
      icon: Sparkles,
      name: 'Optional',
      about: 'Students find it under Optional courses and choose to take it.',
    },
  ]
  return (
    <ActionDialog
      title={course.published ? 'Who takes this course' : 'Publish course'}
      action={course.published ? 'Save changes' : 'Publish course'}
      close={close}
      submit={async (form) => {
        if (some && !chosen.length) throw Error('Choose at least one section.')
        await request('learning/courses', token, {
          ...fields(course),
          required,
          due: (required && String(form.get('due') ?? '')) || null,
          sectionIds: some ? chosen : null,
          inOrder,
          published: true,
        } satisfies CourseCommand)
        done()
      }}
    >
      <div className="full course-choice" role="radiogroup" aria-label="Type of course">
        {kinds.map(({ value, icon: Icon, name, about }) => (
          <label key={name}>
            <input
              type="radio"
              name="required"
              checked={required === value}
              onChange={() => setRequired(value)}
            />
            <Icon size={20} aria-hidden />
            <span>
              <strong>{name}</strong>
              <small>{about}</small>
            </span>
          </label>
        ))}
      </div>
      {required && (
        <div className="full">
          <DatePicker
            label="Finish by (optional)"
            name="due"
            today={day()}
            defaultValue={course.due}
          />
        </div>
      )}
      <div className="full course-who" role="radiogroup" aria-label="Who it is for">
        <strong>Who it is for</strong>
        <label className="check">
          <input type="radio" name="who" checked={!some} onChange={() => setSome(false)} />
          Everyone in {classRange(course)}
        </label>
        <label className="check">
          <input
            type="radio"
            name="who"
            checked={some}
            disabled={!sections.length}
            onChange={() => setSome(true)}
          />
          Only some sections
        </label>
        {some && (
          <div className="course-sections" role="group" aria-label="Sections">
            {sections.map((x) => (
              <label className="check" key={x.id}>
                <Checkbox
                  checked={chosen.includes(x.id)}
                  onCheckedChange={() =>
                    setChosen(
                      chosen.includes(x.id)
                        ? chosen.filter((id) => id !== x.id)
                        : [...chosen, x.id],
                    )
                  }
                />
                {sectionLabel(x)}
              </label>
            ))}
          </div>
        )}
        <div className="course-reach" role="status">
          {(!some || chosen.length > 0) && (
            <p>
              {reach.students
                ? `${count(reach.students, 'student')} ${required ? 'will get' : 'can take'} this course.`
                : 'No students are in these classes yet.'}
            </p>
          )}
          {reach.leftOut.map((x) => (
            <p className="course-left-out" key={`${x.year}/${x.grade}`}>
              {count(x.students, 'student')} in {classTitle(x.grade)} for {academicLabel(x.year)}{' '}
              will not see it. Choose their section too, or everyone.
            </p>
          ))}
        </div>
      </div>
      <label className="full check">
        <Checkbox checked={inOrder} onCheckedChange={(x) => setInOrder(x === true)} />
        Open lessons one after another
      </label>
    </ActionDialog>
  )
}

export function TestDialog({
  course,
  close,
  done,
}: {
  course: OpenCourse
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const quiz = useQuestions(course.questions, false)
  return (
    <ActionDialog
      title="Final test"
      action="Save test"
      size="large"
      side={
        <>
          <label>
            Pass mark (%)
            <input
              name="pass"
              type="number"
              required
              min={1}
              max={100}
              defaultValue={course.pass}
            />
          </label>
          <p className="full finance-copy">
            Students take this after every lesson and can try again. Without questions, finishing
            the lessons completes the course.
          </p>
        </>
      }
      close={close}
      submit={async (form) => {
        await request('learning/courses', token, {
          ...fields(course),
          questions: quiz.values(),
          pass: Number(form.get('pass')),
        } satisfies CourseCommand)
        done()
      }}
    >
      <QuizBuilder quiz={quiz} optional />
    </ActionDialog>
  )
}
