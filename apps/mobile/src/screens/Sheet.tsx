import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Alert,
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type ViewInstance,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { color, installed, widest } from '../theme'
import { Round } from './basics'
import { motion } from './feel'
import { X } from './glyphs'

// The curve of the phone's own sheets.
const glide = Easing.bezier(0.32, 0.72, 0, 1)
const rubber = (distance: number) => Math.sqrt(distance) * 2

// A sheet from the bottom of the screen. It follows the finger and closes on a flick or a long pull.
export function Sheet({
  label,
  close,
  busy = false,
  unsaved,
  children,
}: {
  label: string
  close: () => void
  // Stops the sheet from closing while something is being saved.
  busy?: boolean
  // What would be lost, such as "this message". Closing the sheet asks first.
  unsaved?: string | false
  // `then` runs once the sheet is gone, for what changes the page underneath.
  children: (dismiss: (then?: () => void) => void) => ReactNode
}) {
  const { height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  // How far the sheet is below its place, and its own height.
  const down = useRef(new Animated.Value(height)).current
  const [tall, setTall] = useState(height)
  const size = useRef(0)
  const panel = useRef<ViewInstance>(null)
  const [leaving, setLeaving] = useState(false)
  // With less movement the sheet fades in place.
  const [still] = useState(motion.less)
  const move = (toValue: number, duration: number, then?: () => void) =>
    Animated.timing(down, { toValue, duration, easing: glide, useNativeDriver: installed }).start(
      then,
    )
  // The sheet starts just below the screen. When what it shows gets longer or shorter, its upper
  // edge glides to the new place instead of jumping.
  const fit = () => {
    const next = panel.current?.getBoundingClientRect().height ?? 0
    const change = next - size.current
    if (!next || leaving || Math.abs(change) < 1) return
    const first = !size.current
    size.current = next
    setTall(next)
    if (still && !first) return
    down.setValue(change)
    move(0, 380)
  }
  useLayoutEffect(fit)
  const dismiss = (then?: () => void) => {
    if (leaving) return
    setLeaving(true)
    Keyboard.dismiss()
    move(size.current || height, 300, () => {
      close()
      then?.()
    })
  }
  // Closed by hand, not by a button of what the sheet shows.
  const leave = () => {
    if (busy || leaving) return
    if (!unsaved) return dismiss()
    move(0, 260)
    const question = `Discard ${unsaved}?`
    if (!installed) return void (window.confirm(question) && dismiss())
    Alert.alert(question, undefined, [
      { text: 'Keep writing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => dismiss() },
    ])
  }
  const latest = useRef({ busy, leave })
  latest.current = { busy, leave }
  const drag = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !latest.current.busy,
      onMoveShouldSetPanResponder: () => !latest.current.busy,
      onPanResponderMove: (_, { dy }) => down.setValue(dy > 0 ? dy : -rubber(-dy)),
      onPanResponderRelease: (_, { dy, vy }) => {
        if (dy > 120 || (dy > 12 && vy > 0.11)) latest.current.leave()
        else move(0, 260)
      },
      onPanResponderTerminate: () => move(0, 260),
    }),
  ).current
  const shown = down.interpolate({
    inputRange: [0, tall],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  })
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent onRequestClose={leave}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: shown }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={leave} aria-hidden focusable={false} />
      </Animated.View>
      <KeyboardAvoidingView
        behavior="padding"
        enabled={installed}
        pointerEvents="box-none"
        style={styles.place}
      >
        <Animated.View
          ref={panel}
          onLayout={fit}
          aria-label={label}
          style={[
            styles.panel,
            { maxHeight: height * 0.92 },
            still ? { opacity: shown } : { transform: [{ translateY: down }] },
          ]}
        >
          <View testID="grip" style={styles.grip} {...drag.panHandlers}>
            <View style={styles.bar} />
          </View>
          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={[styles.body, { paddingBottom: 22 + insets.bottom }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children(dismiss)}
          </ScrollView>
          <Round soft aria-label="Close" disabled={busy} onPress={leave} style={styles.close}>
            <X size={18} strokeWidth={2.4} color={color.green} />
          </Round>
          {/* Covers the gap when the sheet is pulled up past its end. */}
          <View style={[styles.tail, { height }]} />
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  dim: { backgroundColor: 'rgba(9, 30, 23, 0.5)' },
  place: { flex: 1, justifyContent: 'flex-end' },
  panel: {
    width: '100%',
    maxWidth: widest,
    alignSelf: 'center',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    backgroundColor: color.white,
  },
  grip: {
    paddingTop: 12,
    paddingBottom: 16,
    alignItems: 'center',
    userSelect: 'none',
    touchAction: 'none',
  },
  close: { position: 'absolute', top: 10, right: 12 },
  bar: { width: 44, height: 5, borderRadius: 3, backgroundColor: '#ccd4e2' },
  body: { gap: 12, paddingHorizontal: 20 },
  tail: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    backgroundColor: color.white,
  },
})
