import type { StepQuestion } from '@campus/contracts'
import { QuestionFields, type Draft } from '../../work/QuestionFields'

export const newQuestion = (at: number | null): StepQuestion => ({
  id: crypto.randomUUID(),
  kind: 'Question',
  prompt: '',
  options: ['', ''],
  answer: 0,
  why: '',
  at,
})

// The same fields as a quiz question, without marks.
export function StepQuestionFields({
  question: q,
  change,
}: {
  question: StepQuestion
  change: (fields: Partial<StepQuestion>) => void
}) {
  // Radio buttons are grouped by this number.
  const key = parseInt(q.id.slice(0, 8), 16)
  return (
    <QuestionFields
      q={{ key, prompt: q.prompt, options: q.options, answer: q.answer, why: q.why, marks: '1' }}
      change={({ key: _, marks: __, ...fields }: Partial<Draft>) => change(fields)}
    />
  )
}
