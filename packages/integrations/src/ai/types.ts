import { setTimeout } from 'node:timers/promises'
import type { AiModel, AiTrouble } from '@campus/contracts'
import type { Account } from '../http'

// One question to a provider. `schema` is the JSON Schema that the answer must follow.
export type AiAsk = {
  model: string
  system: string
  prompt: string
  name: string
  schema: Record<string, unknown>
  // How long to wait, in milliseconds. A question with a backup waits less, and is not asked twice.
  patience?: number
}
// The answer is parsed JSON that nobody has checked yet.
export type AiReply = { answer: unknown; tokensIn: number; tokensOut: number }
export type AiAdapter = {
  models: (account: Account) => Promise<AiModel[]>
  ask: (account: Account, ask: AiAsk) => Promise<AiReply>
}

export class AiFailed extends Error {
  constructor(
    public trouble: AiTrouble,
    // The HTTP status, for the server log. Provider messages can repeat the question, so they are left out.
    public status = 0,
  ) {
    super('The AI provider did not answer: ' + trouble)
  }
}

// Room for the reasoning that comes before the answer, as well as the answer.
export const mostTokens = 16000

export function troubleOf(status: number): AiTrouble {
  if (status === 401 || status === 403) return 'Key'
  if (status === 402 || status === 429) return 'Busy'
  if (status === 503 || status === 529) return 'Crowded'
  if (status === 400 || status === 404 || status === 422) return 'Model'
  return 'Down'
}
export function readJson(text: unknown): unknown {
  if (typeof text !== 'string') throw new AiFailed('Unreadable')
  // A custom model may wrap its answer in a code block.
  const plain = text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')
  try {
    return JSON.parse(plain)
  } catch {
    throw new AiFailed('Unreadable')
  }
}
export const tokens = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0

export const longest = 100000
// Tests make these shorter.
export const retryPauses = [4000]
// Sends to a fixed provider address. Listing models is quick, but writing a quiz can take a minute.
export async function callAi(
  url: string,
  headers: Record<string, string>,
  body?: object,
  patience?: number,
): Promise<any> {
  const signal = AbortSignal.timeout(patience ?? (body ? longest : 15000))
  let trouble: AiFailed
  // A crowded provider often recovers in seconds, so ask once more. Refused requests can still count
  // towards a free account's daily limit (20 a day on some Gemini models), so do not ask again and again.
  for (const pause of patience ? [0] : [...retryPauses, 0]) {
    try {
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body && JSON.stringify(body),
        redirect: 'error',
        signal,
      })
      if (response.ok) return await response.json()
      trouble = new AiFailed(troubleOf(response.status), response.status)
      if (trouble.trouble !== 'Crowded' || !pause) break
      await setTimeout(pause, undefined, { signal })
    } catch {
      throw new AiFailed('Down')
    }
  }
  throw trouble!
}
