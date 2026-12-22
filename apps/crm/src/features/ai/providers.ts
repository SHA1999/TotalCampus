import type { AiProvider } from '@campus/contracts'

export type LiveProvider = Exclude<AiProvider, 'Sample'>
// Where a school gets a key, and what the page says about each provider.
export const providers: { name: LiveProvider; title: string; about: string; keys: string }[] = [
  {
    name: 'Claude',
    title: 'Claude',
    about: 'By Anthropic.',
    keys: 'https://platform.claude.com/settings/keys',
  },
  {
    name: 'ChatGPT',
    title: 'ChatGPT',
    about: 'By OpenAI.',
    keys: 'https://platform.openai.com/api-keys',
  },
  {
    name: 'Gemini',
    title: 'Gemini',
    about: 'By Google.',
    keys: 'https://aistudio.google.com/apikey',
  },
  {
    name: 'Custom',
    title: 'Custom provider',
    about: 'Any service that accepts OpenAI-style chat requests.',
    keys: '',
  },
]
export const titleOf = (name: AiProvider) =>
  providers.find((x) => x.name === name)?.title ?? 'Sample text'
