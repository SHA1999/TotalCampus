import { useRef, useState } from 'react'
import { Library, Plus, Trash2 } from 'lucide-react'
import type { BankCommand, BankQuestion, ClassCard, QuizQuestion } from '@campus/contracts'
import { Button, Checkbox } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useReport } from '@campus/workspace/features/forms/shared'
import { Pending } from '../shared/Frame'
import { count } from '../shared/time'
import { QuizWriter, type QuizStart } from '../ai/QuizWriter'
import {
  blank,
  MarksField,
  QuestionFields,
  toDraft,
  toQuestion,
  type Draft,
} from './QuestionFields'

export const bankPath = (x: Pick<ClassCard, 'sectionId' | 'subjectId'>) =>
  `learning/classes/${x.sectionId}/${x.subjectId}/questions`

export function useQuestions(saved: QuizQuestion[], first = true) {
  const [questions, setQuestions] = useState<Draft[]>(() =>
    saved.length ? saved.map(toDraft) : first ? [blank(0)] : [],
  )
  const next = useRef(questions.length)
  const add = (list: QuizQuestion[]) => {
    // An untouched first question makes room for the ones from the bank.
    const kept = questions.filter((q) => q.prompt || q.options.some(Boolean))
    setQuestions([...kept, ...list.map((q) => toDraft(q, next.current++))].slice(0, 50))
  }
  return {
    questions,
    setQuestions,
    add,
    addBlank: () => setQuestions([...questions, blank(next.current++)]),
    values: () => questions.map(toQuestion),
  }
}

// Writes the questions of a quiz or a final test. With a class, they can come from its question bank.
export function QuizBuilder({
  quiz: { questions, setQuestions, add, addBlank },
  bank,
  lesson,
  start,
  topic,
  optional = false,
}: {
  quiz: ReturnType<typeof useQuestions>
  // What AI should write about. The topic is reported back once it has written.
  lesson?: { id: string; title: string }
  start?: QuizStart
  topic?: (topic: string) => void
  bank?: Pick<ClassCard, 'sectionId' | 'subjectId'>
  optional?: boolean
}) {
  const [choosing, setChoosing] = useState(false)
  const total = questions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0)
  return (
    <div className="full lms-builder">
      {bank && (
        <QuizWriter
          at={bank}
          lesson={lesson}
          start={start}
          written={questions.map((q) => q.prompt.trim()).filter(Boolean)}
          add={(list, about) => {
            add(list)
            topic?.(about)
          }}
        />
      )}
      {questions.map((q, i) => {
        const change = (fields: Partial<Draft>) =>
          setQuestions(questions.map((x) => (x.key === q.key ? { ...x, ...fields } : x)))
        return (
          <div key={q.key} role="group" aria-label={`Question ${i + 1}`}>
            <div className="lms-builder-top">
              <strong>Question {i + 1}</strong>
              <MarksField q={q} change={change} />
              <button
                type="button"
                className="icon"
                aria-label={`Remove question ${i + 1}`}
                disabled={!optional && questions.length === 1}
                onClick={() => setQuestions(questions.filter((x) => x.key !== q.key))}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <QuestionFields q={q} change={change} />
            {bank && <Keep key={JSON.stringify(q)} q={q} bank={bank} number={i + 1} />}
          </div>
        )
      })}
      {choosing && bank && (
        <BankPicker
          key={bankPath(bank)}
          bank={bank}
          close={() => setChoosing(false)}
          add={(list) => {
            add(list)
            setChoosing(false)
          }}
        />
      )}
      <div className="finance-total">
        <div className="finance-actions">
          <Button
            type="button"
            variant="secondary"
            disabled={questions.length === 50}
            onClick={addBlank}
          >
            <Plus size={16} /> Add question
          </Button>
          {bank && !choosing && (
            <Button type="button" variant="secondary" onClick={() => setChoosing(true)}>
              <Library size={16} /> Add from bank
            </Button>
          )}
        </div>
        <span>Total: {count(total, 'mark')}</span>
      </div>
    </div>
  )
}

// Saves one question for later quizzes. The button returns when the question changes.
function Keep({
  q,
  bank,
  number,
}: {
  q: Draft
  bank: Pick<ClassCard, 'sectionId' | 'subjectId'>
  number: number
}) {
  const { token } = useWorkspace()
  const [id] = useState(() => crypto.randomUUID())
  const [state, setState] = useState<'' | 'Saving' | 'Saved'>('')
  const [problem, setProblem] = useState('')
  const ready =
    q.prompt.trim().length > 1 && q.options.every((x) => x.trim()) && Number(q.marks) >= 1
  async function keep() {
    setState('Saving')
    setProblem('')
    try {
      await request('learning/questions', token, {
        id,
        sectionId: bank.sectionId,
        subjectId: bank.subjectId,
        topic: '',
        question: toQuestion(q),
        version: 0,
      } satisfies BankCommand)
      setState('Saved')
    } catch (err) {
      setProblem((err as Error).message)
      setState('')
    }
  }
  if (!ready) return null
  return (
    <>
      {problem && <div role="alert">{problem}</div>}
      {state === 'Saved' ? (
        <small role="status">Saved to the question bank</small>
      ) : (
        <button
          type="button"
          className="text-action"
          aria-label={`Save question ${number} to the bank`}
          disabled={state === 'Saving'}
          onClick={() => void keep()}
        >
          <Library size={14} /> Save to bank
        </button>
      )}
    </>
  )
}

function BankPicker({
  bank,
  add,
  close,
}: {
  bank: Pick<ClassCard, 'sectionId' | 'subjectId'>
  add: (questions: QuizQuestion[]) => void
  close: () => void
}) {
  const { data, error, reload } = useReport<BankQuestion[]>(bankPath(bank))
  const [chosen, setChosen] = useState<string[]>([])
  return (
    <div role="group" aria-label="Question bank">
      <strong>Question bank</strong>
      {!data ? (
        <Pending error={error} reload={reload} label="questions" />
      ) : data.length ? (
        <div className="lms-bank">
          {data.map((x) => (
            <label key={x.id} className="check">
              <Checkbox
                checked={chosen.includes(x.id)}
                onCheckedChange={(on) =>
                  setChosen(on === true ? [...chosen, x.id] : chosen.filter((id) => id !== x.id))
                }
              />
              <span>
                {x.question.prompt}
                <small>
                  {[x.topic, count(x.question.marks, 'mark')].filter(Boolean).join(' · ')}
                </small>
              </span>
            </label>
          ))}
        </div>
      ) : (
        <p className="finance-copy">The bank for this subject is empty.</p>
      )}
      <div className="finance-actions">
        <Button
          type="button"
          disabled={!chosen.length}
          onClick={() => add(data!.filter((x) => chosen.includes(x.id)).map((x) => x.question))}
        >
          Add {chosen.length ? count(chosen.length, 'question') : 'questions'}
        </Button>
        <Button type="button" variant="secondary" onClick={close}>
          Close bank
        </Button>
      </div>
    </div>
  )
}
