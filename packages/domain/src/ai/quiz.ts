import {
  aiAdviceCommand,
  aiQuizCommand,
  quizQuestion,
  type AiAdvice,
  type AiQuiz,
  type QuizQuestion,
} from '@campus/contracts'
import { sql } from '@campus/database'
import { randomInt } from 'node:crypto'
import { denied, Problem } from '../base'
import { workDetail } from '../classwork'
import { classLesson, classRights } from '../teaching'
import { askAi, classForAi, plainRules, source } from './ask'
import type { Run } from './settings'
import { sampleQuiz } from './sample'

const text = (description: string) => ({ type: 'string', description })
const object = (properties: Record<string, object>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
const list = (items: object) => ({ type: 'array', items })

const quizSchema = object({
  questions: list(
    object({
      question: text('The question, up to 300 characters'),
      options: list(text('One option, up to 150 characters')),
      why: text('Why the right option is right, in one or two short sentences for the student'),
      right: { type: 'integer', description: 'The position of the right option, counted from 0' },
    }),
  ),
})
const quizSystem = `You write multiple-choice quizzes for a school in India. A teacher checks every question before students see it.
Each question has exactly 4 different options and exactly one right answer. Work out the answer before you give its position.
The wrong options are mistakes that a student could really make, and are about as long as the right one.
Do not use "all of the above", "none of the above" or options that name other options.
A question must make sense on its own. Never refer to "the text" or "the lesson".
Ask about different ideas, and test understanding as well as memory.
${plainRules}`

const levels = {
  Easy: 'Easy: recall and simple use of one idea.',
  Medium: 'Medium: use an idea in a familiar situation.',
  Hard: 'Hard: combine ideas or use them in a new situation, still within the class level.',
  Mixed: 'Mixed: start with easy questions and end with hard ones.',
}

type Raw = { question?: unknown; options?: unknown; why?: unknown; right?: unknown }
// Keeps the questions that a teacher could save as they are. Providers favour some positions for the right
// answer, so the options are put in a new order here.
export function toQuestions(answer: unknown, most: number, avoid: string[] = []): AiQuiz | null {
  const raw = (answer as { questions?: Raw[] } | null)?.questions
  if (!Array.isArray(raw)) return null
  const plain = (x: string) =>
    x
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  const seen = new Set(avoid.map(plain))
  const questions: QuizQuestion[] = []
  for (const x of raw) {
    if (!Array.isArray(x?.options) || !Number.isInteger(x.right)) continue
    const options = x.options.map((o) => (typeof o === 'string' ? o.trim() : ''))
    const right = options[x.right as number]
    for (let i = options.length - 1; i > 0; i--) {
      const at = randomInt(i + 1)
      ;[options[i], options[at]] = [options[at], options[i]]
    }
    const { success, data } = quizQuestion.safeParse({
      prompt: x.question,
      options,
      answer: options.indexOf(right),
      marks: 1,
      why: typeof x.why === 'string' ? x.why.slice(0, 500) : '',
    })
    if (!success || seen.has(plain(data.prompt))) continue
    seen.add(plain(data.prompt))
    questions.push(data)
  }
  return questions.length ? { questions: questions.slice(0, most) } : null
}

// Nothing is saved. The teacher reads the questions in the quiz form and saves them there.
export async function writeQuiz(run: Run, school: string, input: unknown): Promise<AiQuiz> {
  const c = aiQuizCommand.parse(input)
  return askAi(
    run,
    school,
    { id: c.id, feature: 'Quiz' },
    async (tx) => {
      const at = await classRights(tx, c.sectionId, c.subjectId)
      if (!at.teach) throw denied()
      const lesson = c.lessonId ? await classLesson(tx, at, c.lessonId) : null
      const [subject] = (
        await tx.execute(sql`SELECT name FROM campus.subjects WHERE id=${at.subjectId}`)
      ).rows
      return {
        name: 'quiz',
        schema: quizSchema,
        system: quizSystem,
        prompt: [
          `Write ${c.count} questions for ${classForAi(at.grade)}, subject: ${subject.name}.`,
          levels[c.level],
          c.topic && `Topic from the teacher: ${c.topic}`,
          lesson &&
            `Students have just read this lesson. Ask only about what it teaches.\n${source(lesson.title + '\n\n' + lesson.body)}`,
          c.avoid.length > 0 &&
            `The quiz already has these questions. Write different ones.\n${source(c.avoid.join('\n'))}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        sample: sampleQuiz(c.count, c.topic || lesson!.title, lesson?.body ?? '', c.avoid.length),
      }
    },
    (answer) => toQuestions(answer, c.count, c.avoid),
  )
}

const adviceSchema = object({
  summary: text('How the class did, in at most two short sentences'),
  steps: list(
    object({
      mistake: text('What students mixed up, in one sentence'),
      reteach: text('What to do in the next lesson, in one or two sentences'),
    }),
  ),
})
const adviceSystem = `You help a teacher in India decide what to teach again after a quiz.
You get each question with the number of students who chose each option. You do not know who the students are.
Name the misunderstanding behind the wrong options that several students chose. Do not guess when the numbers are small: say that few students answered.
Give at most 3 steps, the most useful first. Each step is something a teacher can do in 10 minutes with a blackboard.
${plainRules}`

// Only counts leave the school. No student's name, marks or answers are sent.
export async function adviseClass(
  run: Run,
  school: string,
  work: string,
  input: unknown,
): Promise<AiAdvice> {
  const { id } = aiAdviceCommand.parse(input)
  return askAi(
    run,
    school,
    { id, feature: 'Class advice' },
    async (tx) => {
      const { results, questions, grade, subject, title } = await workDetail(tx, work)
      if (!results) throw new Problem(409, 'No student has taken this quiz yet.')
      const lines = questions.map((q, i) => {
        const r = results.questions[i]
        return [
          `${i + 1}. ${q.prompt}`,
          ...q.options.map(
            (o, n) => `- ${o}${n === q.answer ? ' (right answer)' : ''}: ${r.chosen[n]} students`,
          ),
          r.blank > 0 && `- No answer: ${r.blank} students`,
        ]
          .filter(Boolean)
          .join('\n')
      })
      const missed = questions
        .map((q, i) => ({ q, wrong: results.taken - results.questions[i].correct }))
        .filter((x) => x.wrong)
        .sort((a, b) => b.wrong - a.wrong)
        .slice(0, 3)
      return {
        name: 'class_advice',
        schema: adviceSchema,
        system: adviceSystem,
        prompt: `${classForAi(grade)}, subject: ${subject}. ${results.taken} students took the quiz "${title}". The average was ${results.average}%.\n\n${source(lines.join('\n\n'))}`,
        sample: {
          summary: `Sample advice. ${results.taken} of ${results.students} students took this quiz and the average was ${results.average}%.`,
          steps: missed.map(({ q, wrong }) => ({
            mistake: `${wrong} of ${results.taken} did not get this right: ${q.prompt}`,
            reteach: `Go through why the answer is “${q.options[q.answer]}”, then ask the class for one more example.`,
          })),
        },
      }
    },
    (answer) => {
      const { summary, steps } = (answer ?? {}) as Partial<AiAdvice>
      if (typeof summary !== 'string' || !summary.trim() || !Array.isArray(steps)) return null
      return {
        summary: summary.trim().slice(0, 600),
        steps: steps
          .filter((x) => typeof x?.mistake === 'string' && typeof x.reteach === 'string')
          .slice(0, 3)
          .map((x) => ({ mistake: x.mistake.slice(0, 400), reteach: x.reteach.slice(0, 600) })),
      }
    },
  )
}
