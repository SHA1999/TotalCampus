import { callAi, AiFailed, mostTokens, readJson, tokens, type AiAdapter } from './types'

const base = 'https://api.openai.com/v1/'
const headers = (key: string) => ({ authorization: 'Bearer ' + key })
// The list also holds models for sound, pictures and search, which cannot write a quiz.
const writes = /^(gpt|o\d|chatgpt)/
const other = /audio|realtime|image|tts|transcribe|search|embedding|instruct/

export const chatgpt: AiAdapter = {
  async models({ key }) {
    const { data } = await callAi(base + 'models', headers(key))
    return (data as { id: string; created?: number }[])
      .filter((x) => writes.test(x.id) && !other.test(x.id))
      .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
      .map((x) => ({ id: x.id, name: x.id }))
  },
  async ask({ key }, { model, system, prompt, name, schema, patience }) {
    const body = {
      model,
      instructions: system,
      input: prompt,
      max_output_tokens: mostTokens,
      // The provider does not keep the request for later use.
      store: false,
      text: { format: { type: 'json_schema', name, schema, strict: true } },
    }
    const reply = await callAi(base + 'responses', headers(key), body, patience)
    if (reply.status === 'incomplete')
      throw new AiFailed(
        reply.incomplete_details?.reason === 'content_filter' ? 'Declined' : 'Long',
      )
    if (reply.status !== 'completed') throw new AiFailed('Down')
    const parts = (reply.output ?? [])
      .filter((x: { type: string }) => x.type === 'message')
      .flatMap((x: { content?: { type: string; text?: string }[] }) => x.content ?? [])
    if (parts.some((x: { type: string }) => x.type === 'refusal')) throw new AiFailed('Declined')
    return {
      answer: readJson(parts.find((x: { type: string }) => x.type === 'output_text')?.text),
      tokensIn: tokens(reply.usage?.input_tokens),
      tokensOut: tokens(reply.usage?.output_tokens),
    }
  },
}
