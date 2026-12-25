import type { PhonePlatform } from '@campus/contracts'
import type { PhoneAlerts, Taps } from './state'

// The website shows alerts on the Alerts page only.
export const allowAlerts = (_kinds: PhonePlatform[]) => undefined
export const startAlerts = (_token: string) => undefined
export const turnOnAlerts = async (_token: string) => undefined
export const usePhoneAlerts = (): PhoneAlerts => 'unavailable'
export const onTap: Taps = () => () => undefined
