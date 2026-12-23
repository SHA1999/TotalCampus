import { AccessibilityInfo } from 'react-native'
import { NotificationFeedbackType, notificationAsync, selectionAsync } from 'expo-haptics'
import { installed } from '../theme'

// Short taps that can be felt, for moments that matter: something is done, something went wrong, or
// another choice was made. The phone's own setting turns them off.
const play = (task: () => Promise<void>) => {
  if (installed) void task().catch(() => undefined)
}
export const feel = {
  done: () => play(() => notificationAsync(NotificationFeedbackType.Success)),
  problem: () => play(() => notificationAsync(NotificationFeedbackType.Error)),
  choice: () => play(selectionAsync),
}

// Whether the person asked their phone for less movement.
export const motion = { less: false }
const keep = (less: boolean) => void (motion.less = less)
void AccessibilityInfo.isReduceMotionEnabled().then(keep)
AccessibilityInfo.addEventListener('reduceMotionChanged', keep)
