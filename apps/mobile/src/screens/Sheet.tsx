import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { color, installed, widest } from '../theme'
import { easeOut } from './basics'

const rubber = (distance: number) => Math.sqrt(distance) * 2

// A sheet from the bottom of the screen. It follows the finger and closes on a flick or a long pull.
export function Sheet({
  label,
  close,
  busy = false,
  children,
}: {
  label: string
  close: () => void
  // Stops the sheet from closing while something is being saved.
  busy?: boolean
  children: (dismiss: () => void) => ReactNode
}) {
  const { height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  // How far the sheet is below its place.
  const down = useRef(new Animated.Value(height)).current
  const [leaving, setLeaving] = useState(false)
  const move = (toValue: number, duration: number, then?: () => void) =>
    Animated.timing(down, { toValue, duration, easing: easeOut, useNativeDriver: installed }).start(
      then,
    )
  useEffect(() => move(0, 380), [])
  const dismiss = () => {
    if (busy || leaving) return
    setLeaving(true)
    move(height, 220, close)
  }
  const latest = useRef({ busy, dismiss })
  latest.current = { busy, dismiss }
  const drag = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !latest.current.busy,
      onMoveShouldSetPanResponder: () => !latest.current.busy,
      onPanResponderMove: (_, { dy }) => down.setValue(dy > 0 ? dy : -rubber(-dy)),
      onPanResponderRelease: (_, { dy, vy }) => {
        if (dy > 120 || (dy > 12 && vy > 0.11)) latest.current.dismiss()
        else move(0, 260)
      },
      onPanResponderTerminate: () => move(0, 260),
    }),
  ).current
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent onRequestClose={dismiss}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.dim,
          {
            opacity: down.interpolate({
              inputRange: [0, height],
              outputRange: [1, 0],
              extrapolate: 'clamp',
            }),
          },
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={dismiss}
          aria-hidden
          focusable={false}
        />
      </Animated.View>
      <KeyboardAvoidingView
        behavior="padding"
        enabled={installed}
        pointerEvents="box-none"
        style={styles.place}
      >
        <Animated.View
          aria-label={label}
          style={[styles.panel, { maxHeight: height * 0.92, transform: [{ translateY: down }] }]}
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
          {/* Covers the gap when the sheet is pulled up past its end. */}
          <View style={styles.tail} />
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
  bar: { width: 44, height: 5, borderRadius: 3, backgroundColor: '#ccd4e2' },
  body: { gap: 12, paddingHorizontal: 20 },
  tail: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    height: 80,
    backgroundColor: color.white,
  },
})
