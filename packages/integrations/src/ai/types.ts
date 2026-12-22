import type { AiModel } from '@campus/contracts'
import type { Account } from '../http'

// One question to a provider. `schema` is the JSON Schema that the answer must follow.
export type AiAsk = {
  model: string
  system: string
  prompt: string
  name: string
  schema: Record<string, unknown>
}
// The answer is parsed JSON that nobody has checked yet.
export type AiReply = { answer: unknown; tokensIn: number; tokensOut: number }
export type AiAdapter = {
  models: (account: Account) => Promise<AiModel[]>
  ask: (account: Account, ask: AiAsk) => Promise<AiReply>
}

export type AiTrouble = 'Key' | 'Model' | 'Busy' | 'Declined' | 'Long' | 'Unreadable' | 'Down'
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
  if (status === 402 || status === 429 || status === 529) return 'Busy'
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

// Sends to a fixed provider address. Listing models is quick, but writing a quiz can take a minute.
export async function callAi(
  url: string,
  headers: Record<string, string>,
  body?: object,
): Promise<any> {
  let response: Response
  try {
    response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(body ? 100000 : 15000),
    })
    if (response.ok) return await response.json()
  } catch {
    throw new AiFailed('Down')
  }
  throw new AiFailed(troubleOf(response.status), response.status)
}
