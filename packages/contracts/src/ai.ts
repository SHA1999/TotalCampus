import { z } from 'zod'
import type { QuizQuestion } from './learning'

const id = z.uuid().toLowerCase()

// Sample is built in. It writes placeholder text without a key, so the demo and the tests work offline.
export const aiProviders = ['Claude', 'ChatGPT', 'Gemini', 'Custom', 'Sample'] as const
export type AiProvider = (typeof aiProviders)[number]
export const aiFeatures = ['Quiz', 'Lesson', 'Class advice'] as const
export type AiFeature = (typeof aiFeatures)[number]

const address = z
  .string()
  .trim()
  .max(300)
  .regex(/^https:\/\/[^\s/?#@]+\.[^\s?#@]+$/i, 'Enter an address that starts with https://.')
const model = z.string().trim().max(120)
// The address belongs to a custom provider alone.
export const aiConnectCommand = z
  .strictObject({
    provider: z.enum(['Claude', 'ChatGPT', 'Gemini', 'Custom']),
    key: z.string().trim().min(8).max(500).regex(/^\S+$/, 'An API key has no spaces.'),
    address: address.optional(),
  })
  .refine((c) => (c.provider === 'Custom') === !!c.address, {
    message: 'Enter the web address of your custom provider.',
  })
export const aiProviderCommand = z.strictObject({
  provider: z.enum(['Claude', 'ChatGPT', 'Gemini', 'Custom']),
})
export const aiSettingsCommand = z
  .strictObject({
    provider: z.enum(aiProviders).nullable(),
    model,
    dailyLimit: z.number().int().min(1).max(5000),
    version: z.number().int().nonnegative(),
  })
  .refine((c) => !c.provider || c.provider === 'Sample' || c.model, {
    message: 'Choose a model.',
  })

export const quizLevels = ['Easy', 'Medium', 'Hard', 'Mixed'] as const
export const aiQuizLimit = 20
const inClass = { sectionId: id, subjectId: id }
export const aiQuizCommand = z
  .strictObject({
    id,
    ...inClass,
    topic: z.string().trim().max(300),
    lessonId: id.nullable(),
    count: z.number().int().min(1).max(aiQuizLimit),
    level: z.enum(quizLevels),
    // Questions the quiz already has, so the new ones are different.
    avoid: z.array(z.string().trim().max(500)).max(50),
  })
  .refine((c) => c.topic.length > 1 || c.lessonId, { message: 'Enter a topic or choose a lesson.' })
export const aiLessonCommand = z.strictObject({
  id,
  unitId: id,
  title: z.string().trim().min(2).max(120),
  notes: z.string().trim().max(1000),
})
export const aiAdviceCommand = z.strictObject({ id })

export type AiConnectCommand = z.input<typeof aiConnectCommand>
export type AiProviderCommand = z.input<typeof aiProviderCommand>
export type AiSettingsCommand = z.input<typeof aiSettingsCommand>
export type AiQuizCommand = z.input<typeof aiQuizCommand>
export type AiLessonCommand = z.input<typeof aiLessonCommand>
export type AiAdviceCommand = z.input<typeof aiAdviceCommand>

export type AiModel = { id: string; name: string }
export type AiSettings = {
  provider: AiProvider | null
  model: string
  dailyLimit: number
  version: number
  // The server has a place to keep keys, and may contact providers.
  canConnect: boolean
  live: boolean
  // Each saved key shows only its last four characters.
  accounts: { provider: AiProvider; hint: string; address: string }[]
  used: { today: number; month: number; tokensIn: number; tokensOut: number }
  recent: {
    id: string
    name: string
    feature: AiFeature
    provider: string
    model: string
    status: string
    created: string
  }[]
}
// What a teacher needs to know before asking.
export type AiStatus = { ready: boolean; sample: boolean; provider: AiProvider | null }
export type AiQuiz = { questions: QuizQuestion[] }
export type AiLesson = { body: string }
export type AiAdvice = {
  summary: string
  steps: { mistake: string; reteach: string }[]
}
