import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { mark, openingBus, openingHill, openingSchool } from '../screens/art'
import { Txt, easeOut } from '../screens/basics'
import { color, installed } from '../theme'

const phrases = [
  'Small steps, every day.',
  'Curious minds go far.',
  'Every question is a good start.',
  'Good things grow with practice.',
  'Learn something new today.',
  'Big dreams start in a classroom.',
  'Today’s effort is tomorrow’s pride.',
]
// Long enough to read the phrase after signing in. Shorter when the app is opened again.
const first = 1900
const again = 1200

type Openings = {
  // Covers the app while the school loads. `quick` is for someone who is already signed in.
  show: (school?: string, quick?: boolean) => void
  // The school is on the screen underneath, or something has to be said there.
  loaded: () => void
}
const OpeningContext = createContext<Openings>({ show: () => undefined, loaded: () => undefined })
export const useOpening = () => useContext(OpeningContext)

export function OpeningProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<{ school?: string; until: number }>()
  const [ready, setReady] = useState(false)
  const show = useCallback((school?: string, quick?: boolean) => {
    setReady(false)
    setShown((now) => now ?? { school, until: Date.now() + (quick ? again : first) })
  }, [])
  const loaded = useCallback(() => setReady(true), [])
  const value = useMemo(() => ({ show, loaded }), [show, loaded])
  return (
    <OpeningContext.Provider value={value}>
      <View
        style={styles.fill}
        aria-hidden={!!shown}
        importantForAccessibility={shown ? 'no-hide-descendants' : 'auto'}
      >
        {children}
      </View>
      {shown && <Opening {...shown} ready={ready} done={() => setShown(undefined)} />}
    </OpeningContext.Provider>
  )
}

function Opening({
  school,
  until,
  ready,
  done,
}: {
  school?: string
  until: number
  ready: boolean
  done: () => void
}) {
  const [words] = useState(() => phrases[Math.floor(Math.random() * phrases.length)]!.split(' '))
  const [arrive] = useState(() => new Animated.Value(0))
  const [drive] = useState(() => new Animated.Value(0))
  const [bob] = useState(() => new Animated.Value(0))
  const [leave] = useState(() => new Animated.Value(0))
  const finish = useRef(done)
  finish.current = done

  useEffect(() => {
    const move = (value: Animated.Value, toValue: number, duration: number, easing = easeOut) =>
      Animated.timing(value, { toValue, duration, easing, useNativeDriver: installed })
    const bump = Easing.inOut(Easing.quad)
    const ride = Animated.loop(
      Animated.sequence([move(bob, 1, 260, bump), move(bob, 0, 260, bump)]),
    )
    move(arrive, 1, 900, Easing.linear).start()
    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((still) => {
        if (still) return drive.setValue(1)
        ride.start()
        move(drive, 1, 1500).start()
      })
    return () => ride.stop()
  }, [arrive, bob, drive])

  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(
      () =>
        Animated.timing(leave, {
          toValue: 1,
          duration: 280,
          easing: easeOut,
          useNativeDriver: installed,
        }).start(() => finish.current()),
      Math.max(0, until - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [ready, until, leave])

  // Each part rises into place a little after the one before it.
  const rise = (turn: number) => {
    const inputRange = [turn * 0.09, turn * 0.09 + 0.36]
    const between = (outputRange: number[]) =>
      arrive.interpolate({
        inputRange,
        outputRange,
        easing: Easing.out(Easing.cubic),
        extrapolate: 'clamp',
      })
    return { opacity: between([0, 1]), transform: [{ translateY: between([14, 0]) }] }
  }
  return (
    <Animated.View
      role="status"
      aria-label={'Opening. ' + words.join(' ')}
      accessible
      style={[
        StyleSheet.absoluteFill,
        styles.page,
        { opacity: leave.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) },
      ]}
    >
      <LinearGradient
        colors={[color.top, color.green, color.deep]}
        start={{ x: 0.3, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.middle} aria-hidden>
        <Animated.View style={[styles.logo, rise(0)]}>
          <Image source={mark} style={{ width: 54, height: 54 }} alt="" />
        </Animated.View>
        {!!school && (
          <Animated.View style={rise(1)}>
            <Txt weight={600} tone={color.mint} style={styles.center}>
              {school}
            </Txt>
          </Animated.View>
        )}
        <View style={styles.phrase}>
          {words.map((word, i) => (
            <Animated.View key={i} style={rise(2 + i * 0.7)}>
              <Txt size={30} weight={800} tone={color.white}>
                {word}
              </Txt>
            </Animated.View>
          ))}
        </View>
      </View>
      <Animated.View style={[styles.scene, { opacity: rise(1).opacity }]} aria-hidden>
        <Image source={openingSchool} style={StyleSheet.absoluteFill} alt="" />
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              transform: [
                { translateX: drive.interpolate({ inputRange: [0, 1], outputRange: [-300, 0] }) },
                { translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) },
              ],
            },
          ]}
        >
          <Image source={openingBus} style={StyleSheet.absoluteFill} alt="" />
        </Animated.View>
        <Image source={openingHill} style={StyleSheet.absoluteFill} alt="" />
      </Animated.View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { overflow: 'hidden', zIndex: 2 },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28 },
  logo: {
    width: 84,
    height: 72,
    marginBottom: 10,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.white,
  },
  center: { textAlign: 'center' },
  phrase: {
    maxWidth: 330,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 8,
  },
  // The drawing is 210 by 170.
  scene: { width: '100%', aspectRatio: 210 / 170 },
})
