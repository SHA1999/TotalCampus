import type { PhoneTap } from '@campus/contracts'

// 'blocked' means that only the phone's own settings can allow alerts now.
export type PhoneAlerts = 'unavailable' | 'ask' | 'blocked' | 'on'
export type Taps = (open: (tap: PhoneTap) => void) => () => void
