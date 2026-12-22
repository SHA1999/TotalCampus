import type { AiStatus } from '@campus/contracts'
import { useReport } from '@campus/workspace/features/forms/shared'

// Undefined until the server says whether this school has AI.
export const useAi = () => useReport<AiStatus>('ai/status').data
export const aiOff =
  'AI is not set up for your school. An administrator can connect it in School settings, under AI.'
