import type { AiProvider } from '@campus/contracts'
import type { AiAdapter } from './types'
import { chatgpt } from './chatgpt'
import { claude } from './claude'
import { custom } from './custom'
import { gemini } from './gemini'

export const aiAdapters: Record<Exclude<AiProvider, 'Sample'>, AiAdapter> = {
  Claude: claude,
  ChatGPT: chatgpt,
  Gemini: gemini,
  Custom: custom,
}
export { AiFailed, retryPauses, type AiAsk, type AiReply, type AiTrouble } from './types'
export { customUrl, customWith, publicAddress } from './custom'
