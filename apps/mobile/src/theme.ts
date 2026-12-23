import { Platform } from 'react-native'

// True inside the Android and iPhone app. False for the same screens at /m of the website.
export const installed = Platform.OS !== 'web'

// Green is the only main colour, with gold in the icons.
export const color = {
  green: '#0f6b4d',
  deep: '#0a4532',
  // The top of the green header, also behind the phone's clock.
  top: '#0c573f',
  mint: '#d9f2e6',
  tint: '#e2f5eb',
  soft: '#f0f4f8',
  ground: '#f3f5fa',
  track: '#e6eaf3',
  text: '#0f1b33',
  muted: '#52607a',
  line: '#e3e8f0',
  field: '#c5cede',
  bad: '#b42318',
  badTint: '#fde8e6',
  warn: '#7a5300',
  warnTint: '#fff1cc',
  orange: '#ff8a4c',
  white: '#ffffff',
}
export const fill = [color.green, color.deep] as const
export const shadow = '0px 14px 34px rgba(15, 27, 51, 0.09)'
export const lifted = '0px 14px 34px rgba(15, 27, 51, 0.18)'

export type Weight = 400 | 500 | 600 | 700 | 800
// Android needs one font family for each weight.
export const fonts: Record<Weight, string> = {
  400: 'Figtree_400Regular',
  500: 'Figtree_500Medium',
  600: 'Figtree_600SemiBold',
  700: 'Figtree_700Bold',
  800: 'Figtree_800ExtraBold',
}
// The widest the app gets, such as on a tablet or a computer.
export const widest = 480

// How far the floating menu sits from the bottom of the screen. The design has 16. An iPhone's line
// at the bottom needs a little more, and the menu stays clear of Android's back and home buttons.
export const menuEdge = (inset: number) => {
  if (Platform.OS !== 'android') return Math.max(16, inset - 13)
  return inset > 30 ? inset + 8 : Math.max(16, inset)
}
