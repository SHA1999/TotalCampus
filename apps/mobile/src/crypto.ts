import { getRandomValues, randomUUID } from 'expo-crypto'

// The shared code makes IDs the way browsers do. Phones have no `crypto` of their own.
const missing = globalThis as unknown as { crypto?: { randomUUID?: () => string } }
if (!missing.crypto?.randomUUID)
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: { getRandomValues, randomUUID },
  })
