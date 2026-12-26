import { callAi, AiFailed, mostTokens, readJson, tokens, type AiAdapter } from './types'

const base = 'https://api.anthropic.com/v1/'
const headers = (key: string) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' })

export const claude: AiAdapter = {
  async models({ key }) {
    const { data } = await callAi(base + 'models?limit=100', headers(key))
    return data.map((x: { id: string; display_name?: string }) => ({
      id: x.id,
      name: x.display_name || x.id,
    }))
  },
  async ask({ key }, { model, system, prompt, schema, patience }) {
    const body = {
      model,
      max_tokens: mostTokens,
      system,
      messages: [{ role: 'user', content: prompt }],
      output_config: { format: { type: 'json_schema', schema } },
    }
    const reply = await callAi(base + 'messages', headers(key), body, patience)
    if (reply.stop_reason === 'refusal') throw new AiFailed('Declined')
    if (reply.stop_reason === 'max_tokens') throw new AiFailed('Long')
    if (reply.stop_reason !== 'end_turn') throw new AiFailed('Unreadable')
    const text = reply.content?.findLast((x: { type: string }) => x.type === 'text')?.text
    return {
      answer: readJson(text),
      tokensIn: tokens(reply.usage?.input_tokens),
      tokensOut: tokens(reply.usage?.output_tokens),
    }
  },
}
