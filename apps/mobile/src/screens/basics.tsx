import { useRef, type ReactNode, type Ref } from 'react'
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type AccessibilityState,
  type PressableProps,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { color, fill, fonts, installed, type Weight } from '../theme'

export const easeOut = Easing.bezier(0.23, 1, 0.32, 1)

export function Txt({
  size = 15,
  weight = 400,
  tone = color.text,
  style,
  ...rest
}: TextProps & { size?: number; weight?: Weight; tone?: string }) {
  return (
    <Text
      // The phone's own text size is respected, up to where the screens still fit.
      maxFontSizeMultiplier={1.7}
      {...rest}
      style={[
        {
          color: tone,
          fontFamily: fonts[weight],
          fontSize: size,
          lineHeight: Math.round(size * (size > 20 ? 1.2 : 1.4)),
          fontVariant: ['tabular-nums'],
        },
        style,
      ]}
    />
  )
}
export const Small = (props: Parameters<typeof Txt>[0]) => (
  <Txt size={13} tone={color.muted} {...props} />
)
export const Note = (props: Parameters<typeof Txt>[0]) => (
  <Txt size={14} tone={color.muted} {...props} />
)
export function Heading({ level = 2, ...rest }: Parameters<typeof Txt>[0] & { level?: 1 | 2 }) {
  return <Txt role="heading" aria-level={level} size={18} weight={700} {...rest} />
}

type Role = 'button' | 'checkbox' | 'radio' | 'link'
export type PressProps = Omit<PressableProps, 'style' | 'children' | 'role'> & {
  role?: Role
  state?: AccessibilityState
  // In a menu: whether this is the page on screen.
  current?: boolean
  style?: StyleProp<ViewStyle>
  children?: ReactNode
  // Rows only fade, because a whole line that shrinks looks broken.
  fade?: boolean
}

// A phone says "selected". On the web a button has no such state: it is pressed, or the current page.
const chosen = (selected?: boolean, current?: boolean) =>
  installed
    ? { 'aria-selected': current ?? selected }
    : { 'aria-pressed': selected, 'aria-current': current ? ('page' as const) : undefined }

// Everything that can be pressed gives a little under the finger.
export function Press({
  style,
  state,
  current,
  fade,
  disabled,
  role = 'button',
  ...rest
}: PressProps) {
  const down = useRef(new Animated.Value(0)).current
  const move = (toValue: number) =>
    Animated.timing(down, {
      toValue,
      duration: 160,
      easing: easeOut,
      useNativeDriver: installed,
    }).start()
  return (
    <Animated.View
      style={[
        layoutOf(style),
        fade
          ? { opacity: down.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] }) }
          : {
              transform: [
                { scale: down.interpolate({ inputRange: [0, 1], outputRange: [1, 0.97] }) },
              ],
            },
      ]}
    >
      <Pressable
        role={role}
        aria-checked={state?.checked}
        {...chosen(state?.selected, current)}
        aria-expanded={state?.expanded}
        aria-disabled={!!disabled}
        disabled={disabled}
        onPressIn={() => move(1)}
        onPressOut={() => move(0)}
        {...rest}
        style={[styles.press, insideOf(style), disabled && styles.off]}
      />
    </Animated.View>
  )
}
// The moving box takes its place in the page. The rest of the style belongs to what is inside.
const outer = [
  'alignSelf',
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'width',
  'margin',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginHorizontal',
  'marginVertical',
  'position',
  'top',
  'right',
] as const
const layoutOf = (style: StyleProp<ViewStyle>) => {
  const flat = StyleSheet.flatten(style) ?? {}
  return Object.fromEntries(outer.filter((x) => x in flat).map((x) => [x, flat[x]])) as ViewStyle
}
const insideOf = (style: StyleProp<ViewStyle>) => {
  const flat = { ...StyleSheet.flatten(style) }
  for (const x of outer) delete flat[x]
  return flat
}

export function Button({
  children,
  soft,
  small,
  icon,
  style,
  ...rest
}: Omit<PressProps, 'children'> & {
  children: string
  soft?: boolean
  small?: boolean
  icon?: ReactNode
}) {
  return (
    <Press
      {...rest}
      style={[
        styles.button,
        small ? styles.small : !soft && styles.raised,
        soft && { backgroundColor: color.tint },
        style,
      ]}
    >
      {!soft && <Fill />}
      {icon && <View>{icon}</View>}
      <Txt size={small ? 15 : 16} weight={700} tone={soft ? color.green : color.white}>
        {children}
      </Txt>
    </Press>
  )
}
export function Fill() {
  return (
    <LinearGradient
      colors={fill}
      start={{ x: 0.3, y: 0 }}
      end={{ x: 0.7, y: 1 }}
      style={[StyleSheet.absoluteFill, { borderRadius: 999 }]}
    />
  )
}
export function TextButton({
  children,
  style,
  ...rest
}: Omit<PressProps, 'children'> & { children: string }) {
  return (
    <Press {...rest} fade style={[styles.link, style]}>
      <Txt size={14} weight={700} tone={color.green}>
        {children}
      </Txt>
    </Press>
  )
}
export function Round({ soft, style, ...rest }: PressProps & { soft?: boolean }) {
  return (
    <Press
      {...rest}
      style={[
        styles.round,
        soft ? { backgroundColor: color.tint } : { backgroundColor: 'rgba(255, 255, 255, 0.16)' },
        style,
      ]}
    />
  )
}

// A line of text to fill in, with its name above.
export function Field({
  label,
  style,
  start,
  ref,
  ...rest
}: TextInputProps & { label: string; start?: boolean; ref?: Ref<TextInputInstance> }) {
  return (
    <View style={styles.field}>
      <Txt
        size={start ? 14 : 13.5}
        weight={start ? 700 : 600}
        tone={start ? color.text : color.muted}
      >
        {label}
      </Txt>
      <TextInput
        ref={ref}
        aria-label={label}
        maxFontSizeMultiplier={1.7}
        placeholderTextColor="#5f6c85"
        selectionColor={color.green}
        {...rest}
        style={[
          styles.input,
          start && styles.startInput,
          rest.multiline && { minHeight: 110, textAlignVertical: 'top' },
          style,
        ]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  press: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.5 },
  button: {
    gap: 8,
    minHeight: 52,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 999,
  },
  raised: { boxShadow: '0px 10px 22px rgba(10, 69, 50, 0.2)' },
  small: { alignSelf: 'flex-start', minHeight: 44, paddingVertical: 8, paddingHorizontal: 18 },
  link: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'flex-start' },
  round: { width: 44, height: 44, borderRadius: 22 },
  field: { gap: 6 },
  input: {
    minHeight: 50,
    paddingVertical: 12,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderColor: color.field,
    borderRadius: 18,
    backgroundColor: color.white,
    color: color.text,
    outlineColor: color.green,
    fontFamily: fonts[500],
    // Smaller text makes an iPhone zoom in.
    fontSize: 16,
  },
  startInput: { minHeight: 52, backgroundColor: color.soft, fontSize: 17 },
})
