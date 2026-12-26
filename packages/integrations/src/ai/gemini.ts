import { callAi, AiFailed, mostTokens, readJson, tokens, type AiAdapter } from './types'

const base = 'https://generativelanguage.googleapis.com/v1beta/'
const headers = (key: string) => ({ 'x-goog-api-key': key })
const other =
  /image|banana|omni|tts|audio|live|transcribe|embedding|robotics|computer-use|customtools|decision/
type Listed = { name: string; displayName?: string; supportedGenerationMethods?: string[] }

export const gemini: AiAdapter = {
  async models({ key }) {
    const { models = [] } = await callAi(base + 'models?pageSize=1000', headers(key))
    return (models as Listed[])
      .map((x) => ({ ...x, id: x.name.replace(/^models\//, '') }))
      .filter(
        (x) =>
          x.id.startsWith('gemini') &&
          !other.test(x.id) &&
          x.supportedGenerationMethods?.includes('generateContent'),
      )
      .map((x) => ({ id: x.id, name: x.displayName || x.id }))
  },
  async ask({ key }, { model, system, prompt, schema, patience }) {
    const url = base + 'models/' + encodeURIComponent(model) + ':generateContent'
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens: mostTokens,
        responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema } },
      },
    }
    const reply = await callAi(url, headers(key), body, patience)
    const [candidate] = reply.candidates ?? []
    if (!candidate || reply.promptFeedback?.blockReason) throw new AiFailed('Declined')
    if (candidate.finishReason === 'MAX_TOKENS') throw new AiFailed('Long')
    if (candidate.finishReason !== 'STOP')
      throw new AiFailed(
        /SAFETY|PROHIBITED|BLOCKLIST|SPII|RECITATION/.test(candidate.finishReason)
          ? 'Declined'
          : 'Unreadable',
      )
    // Reasoning arrives in parts marked as thoughts.
    const text = (candidate.content?.parts ?? [])
      .filter((x: { thought?: boolean; text?: string }) => !x.thought && x.text)
      .map((x: { text: string }) => x.text)
      .join('')
    const usage = reply.usageMetadata
    return {
      answer: readJson(text),
      tokensIn: tokens(usage?.promptTokenCount),
      tokensOut: tokens(usage?.candidatesTokenCount) + tokens(usage?.thoughtsTokenCount),
    }
  },
}
