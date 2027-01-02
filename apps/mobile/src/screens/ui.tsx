import {
  Children,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type Ref,
} from 'react'
import {
  Animated,
  KeyboardAvoidingView,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, FileText } from './glyphs'
import { useIsFocused, useRoute } from '@react-navigation/native'
import type { FileRef } from '@campus/contracts'
import { hasSeveral } from '@campus/workspace/lib/child'
import { fileSize, useOpenFile } from '@campus/workspace/features/files/files'
import { color, fill, installed, menuEdge, shadow } from '../theme'
import { icons, mark, school, type IconName } from './art'
import { Button, Heading, Note, Press, Round, Small, Txt, easeOut } from './basics'
import { Drawing } from './Drawing'
import { feel } from './feel'
import { useSchools } from '../start/schools'
import { firstName, usePhone } from './phone'
import { Player } from './Player'
import { useToTop, type View as Page } from './route'
import { useStore } from './store'

export type { IconName }

export function Icon({ name, size = 40 }: { name: IconName; size?: number }) {
  return <Drawing source={icons[name]} style={{ width: size, height: size }} />
}

export function Initial({ name }: { name: string }) {
  return (
    <View style={styles.initial} aria-hidden>
      <Txt size={18} weight={800} tone={color.green}>
        {firstName(name)[0]?.toUpperCase()}
      </Txt>
    </View>
  )
}

// The green header with its drawing. The cards of the page overlap its lower edge.
export function Header({ home, children }: { home?: boolean; children: ReactNode }) {
  const top = useSafeAreaInsets().top
  const width = home ? 212 : 150
  return (
    <LinearGradient
      colors={fill}
      start={{ x: 0.3, y: 0 }}
      end={{ x: 0.7, y: 1 }}
      style={[
        styles.header,
        { minHeight: (home ? 304 : 186) + top, paddingTop: 18 + top },
        home && { paddingBottom: 62 },
      ]}
    >
      <Drawing
        source={school}
        style={[styles.scene, { width, height: width }]}
        contentFit="contain"
        contentPosition="bottom right"
      />
      <LinearGradient
        colors={['#0d5b42', 'rgba(12, 88, 63, 0)']}
        start={{ x: home ? 0.4 : 0.44, y: 0 }}
        end={{ x: home ? 0.7 : 0.82, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      {children}
    </LinearGradient>
  )
}
export function Logo() {
  return (
    <View style={styles.logo}>
      <Image
        source={mark}
        style={{ width: 34, height: 34 }}
        alt="CampusWeave"
        accessibilityLabel="CampusWeave"
      />
    </View>
  )
}

// The logo and the profile button stay on the page. As it scrolls, they move up into a slim green
// bar and the title of the page appears between them.
function TopBar({
  title,
  scrolled,
  late,
  children,
}: {
  title: string
  scrolled: Animated.Value
  // How far the page scrolls before its large title is gone.
  late: number
  children: [ReactNode, ReactNode]
}) {
  const { top } = useSafeAreaInsets()
  const follow = (inputRange: number[], outputRange: number[]) =>
    scrolled.interpolate({ inputRange, outputRange, extrapolate: 'clamp' })
  const seen = follow([late, late + 16], [0, 1])
  return (
    <View style={[styles.bar, { height: top + 62 }]} pointerEvents="box-none">
      <Animated.View
        pointerEvents="none"
        style={[styles.barFill, { opacity: follow([0, 12], [0, 1]) }]}
      />
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.top,
          styles.barRow,
          // Pulling the page down takes them along.
          { top: top + 18, transform: [{ translateY: follow([-600, 0, 10], [600, 0, -10]) }] },
        ]}
      >
        {children[0]}
        <Animated.View
          aria-hidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={[
            styles.barTitle,
            { opacity: seen, transform: [{ translateY: follow([late, late + 16], [8, 0]) }] },
          ]}
        >
          <Txt size={17} weight={700} tone={color.white} numberOfLines={1}>
            {title}
          </Txt>
        </Animated.View>
        {children[1]}
      </Animated.View>
    </View>
  )
}

// The names of the children in the header. Home can also show all of them together.
function ChildSwitch({ home }: { home?: boolean }) {
  const { family, child, parent, all, choose } = usePhone()
  const { name: view } = useRoute()
  if (!parent || family.children.length < 2) return null
  const options = [
    ...(home && hasSeveral(family.children)
      ? [{ id: null, label: 'All', name: 'All children' }]
      : []),
    ...family.children.map((x) => ({ id: x.id, label: firstName(x.name), name: x.name })),
  ]
  return (
    <HeaderChoice
      label="Child"
      options={options}
      chosen={home && all ? null : child.id}
      choose={(id) => choose(id, view as Page)}
    />
  )
}

// Someone who works at the school and has children there sees one of the two at a time.
export function SideSwitch() {
  const { sides } = useSchools()
  if (!sides) return null
  return (
    <HeaderChoice
      label="My children or my work"
      options={[
        { id: 'children', label: 'My children', name: 'My children' },
        { id: 'work', label: 'My work', name: 'My work' },
      ]}
      chosen={sides.work ? 'work' : 'children'}
      choose={(id) => sides.choose(id === 'work')}
    />
  )
}

function HeaderChoice<T extends string | null>({
  label,
  options,
  chosen,
  choose,
}: {
  label: string
  options: { id: T; label: string; name: string }[]
  chosen: T
  choose: (id: T) => void
}) {
  return (
    <ScrollView
      horizontal
      role="group"
      aria-label={label}
      showsHorizontalScrollIndicator={false}
      style={styles.switch}
      contentContainerStyle={styles.names}
    >
      {options.map((x) => {
        const on = x.id === chosen
        return (
          <Press
            key={x.id ?? 'all'}
            aria-label={x.name}
            state={{ selected: on }}
            onPress={() => {
              if (on) return
              feel.choice()
              choose(x.id)
            }}
            style={[styles.name, on && { backgroundColor: color.white }]}
          >
            <Txt size={14.5} weight={700} tone={on ? color.green : color.white}>
              {x.label}
            </Txt>
          </Press>
        )
      })}
    </ScrollView>
  )
}

// A page of the app: the green header, then cards that overlap it.
export function Screen({
  title,
  sub,
  home,
  perChild,
  aside,
  lead,
  foot,
  scroller,
  onGrow,
  children,
}: {
  title: string
  sub?: ReactNode
  home?: boolean
  // A page about one child, which a parent can switch to another child.
  perChild?: boolean
  // Replaces the profile button, such as with the time left in a quiz.
  aside?: ReactNode
  // Sits in the header under the title.
  lead?: ReactNode
  // Stays at the bottom of the screen in place of the menu.
  foot?: ReactNode
  scroller?: Ref<ScrollViewInstance>
  // Called when the page gets longer or shorter.
  onGrow?: () => void
  children: ReactNode
}) {
  const { tab, back, go, person, unread, messages } = usePhone()
  const insets = useSafeAreaInsets()
  const store = useStore()
  const [pulling, setPulling] = useState(false)
  const count = unread + messages
  const own = useRef<ScrollViewInstance>(null)
  const focused = useIsFocused()
  // Pages below this one stay open, so only the one in front names the browser tab.
  useEffect(() => {
    if (!installed && focused) document.title = (home ? 'Home' : title) + ' · CampusWeave'
  }, [focused, home, title])
  useToTop(tab, () => own.current?.scrollTo({ y: 0, animated: true }))
  const [scrolled] = useState(() => new Animated.Value(0))
  const [onScroll] = useState(() =>
    Animated.event([{ nativeEvent: { contentOffset: { y: scrolled } } }], {
      useNativeDriver: installed,
    }),
  )
  const pull = async () => {
    setPulling(true)
    await store.refresh()
    setPulling(false)
  }
  return (
    <KeyboardAvoidingView behavior="padding" enabled={installed} style={styles.page}>
      <TopBar title={title} scrolled={scrolled} late={home ? 44 : 36}>
        {tab ? (
          <Logo />
        ) : (
          <Round aria-label="Back" onPress={back}>
            <ChevronLeft size={22} color={color.white} />
          </Round>
        )}
        {aside || (
          <Press
            aria-label={count ? `Profile, ${count} new` : 'Profile'}
            onPress={() => go('profile')}
            style={styles.me}
          >
            <Txt size={18} weight={800} tone={color.green}>
              {firstName(person)[0]?.toUpperCase()}
            </Txt>
            {count > 0 && <View style={styles.dot} />}
          </Press>
        )}
      </TopBar>
      <Animated.ScrollView
        ref={scroller ?? own}
        scrollEventThrottle={16}
        onScroll={onScroll}
        role="main"
        style={styles.page}
        contentContainerStyle={{ paddingBottom: foot ? 16 : 100 + menuEdge(insets.bottom) }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        onContentSizeChange={onGrow}
        refreshControl={
          installed ? (
            <RefreshControl
              refreshing={pulling}
              onRefresh={() => void pull()}
              progressViewOffset={insets.top}
              colors={[color.green]}
              tintColor={color.green}
            />
          ) : undefined
        }
      >
        <Header home={home}>
          <View style={styles.top} />
          <View style={{ marginTop: home ? 24 : 12 }}>
            <Heading
              level={1}
              size={home ? 28 : 26}
              weight={800}
              tone={color.white}
              numberOfLines={2}
              style={[styles.title, !home && { marginRight: 84 }]}
            >
              {title}
            </Heading>
            {typeof sub === 'string' ? (
              <Txt
                size={14.5}
                tone={color.mint}
                style={[{ marginTop: 5 }, !home && { marginRight: 96 }]}
              >
                {sub}
              </Txt>
            ) : (
              sub
            )}
            {home && <SideSwitch />}
            {perChild && <ChildSwitch home={home} />}
            {lead}
          </View>
        </Header>
        <View style={[styles.cards, home && { marginTop: -40, gap: 16 }]}>{children}</View>
      </Animated.ScrollView>
      {foot}
    </KeyboardAvoidingView>
  )
}

export function Card({
  title,
  aside,
  label,
  style,
  children,
}: {
  title?: string
  aside?: ReactNode
  label?: string
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  return (
    <View role="region" aria-label={label ?? title} style={[styles.card, style]}>
      {title && (
        <View style={styles.cardTop}>
          <Heading style={{ flexShrink: 1 }}>{title}</Heading>
          {aside}
        </View>
      )}
      {children}
    </View>
  )
}

export type Tone = 'good' | 'warn' | 'bad' | 'solid' | 'quiet'
const tones: Record<Tone, [string, string]> = {
  good: [color.tint, color.green],
  warn: [color.warnTint, color.warn],
  bad: [color.badTint, color.bad],
  solid: [color.green, color.white],
  quiet: [color.soft, color.muted],
}
export function Pill({ tone = 'good', children }: { tone?: Tone; children: ReactNode }) {
  const [backgroundColor, text] = tones[tone]
  return (
    <View style={[styles.pill, { backgroundColor }]}>
      <Txt size={12.5} weight={700} tone={text} numberOfLines={1}>
        {children}
      </Txt>
    </View>
  )
}

// Lines with a thin rule between them.
export function List({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <View role="list" aria-label={label} style={styles.list}>
      {Children.toArray(children).map((x, i) => (
        <View key={i} role="listitem" style={i > 0 && styles.rule}>
          {x}
        </View>
      ))}
    </View>
  )
}

// One line of a list. It is a button when something happens on tap.
export function Row({
  start,
  title,
  sub,
  end,
  open,
  children,
}: {
  start?: ReactNode
  title: string
  sub?: string
  end?: ReactNode
  open?: () => void
  children?: ReactNode
}) {
  const body = (
    <>
      {start}
      <View style={styles.rowText}>
        <Txt weight={600}>{title}</Txt>
        {!!sub && <Small numberOfLines={3}>{sub}</Small>}
        {children}
      </View>
      {end}
      {open && !end && <ChevronRight size={20} color={color.muted} />}
    </>
  )
  return open ? (
    <Press fade onPress={open} style={styles.row}>
      {body}
    </Press>
  ) : (
    <View style={styles.row}>{body}</View>
  )
}

export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const part = max ? Math.min(1, value / max) : 0
  return (
    <View style={styles.meter} role="img" aria-label={label} accessible>
      <LinearGradient
        colors={['#5cb992', color.green]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ width: `${part * 100}%`, height: 8, borderRadius: 4 }}
      />
    </View>
  )
}

export function Empty({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <Card label="Nothing here" style={styles.empty}>
      <Icon name={icon} size={72} />
      <Txt tone={color.muted} style={styles.center}>
        {children}
      </Txt>
    </Card>
  )
}

// While a screen loads for the first time, or when it cannot load.
export function Pending({ error, reload }: { error: string; reload: () => Promise<void> }) {
  const glow = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (error) return
    const step = (toValue: number) =>
      Animated.timing(glow, { toValue, duration: 1400, useNativeDriver: installed })
    const pulse = Animated.loop(Animated.sequence([step(0.55), step(1)]))
    pulse.start()
    return () => pulse.stop()
  }, [error, glow])
  if (error)
    return (
      <Card label="Problem" style={styles.empty}>
        <Txt role="alert" tone={color.muted} style={styles.center}>
          {error}
        </Txt>
        <Button soft style={styles.wide} onPress={() => void reload()}>
          Try again
        </Button>
      </Card>
    )
  return (
    <Animated.View
      role="status"
      aria-label="Loading"
      style={[styles.card, { gap: 18, opacity: glow }]}
    >
      {[0, 1, 2].map((x) => (
        <View key={x} style={{ gap: 8 }}>
          <View style={[styles.bone, { width: '62%' }]} />
          <View style={[styles.bone, { width: '38%' }]} />
        </View>
      ))}
    </Animated.View>
  )
}

export function Problem({ children }: { children: string }) {
  useEffect(() => {
    if (children) feel.problem()
  }, [children])
  return children ? (
    <View role="alert" aria-live="assertive" style={styles.problem}>
      <Txt size={14.5} tone={color.bad}>
        {children}
      </Txt>
    </View>
  ) : null
}

function FileButton({
  Mark,
  open,
  link,
  children,
}: {
  Mark: ComponentType<{ size: number; color: string }>
  open: () => void
  link?: boolean
  children: ReactNode
}) {
  return (
    <Press role={link ? 'link' : 'button'} onPress={open} style={styles.file}>
      <Mark size={18} color={color.green} />
      {children}
    </Press>
  )
}
export function OutsideLink({ href, children }: { href: string; children: string }) {
  return (
    <FileButton link Mark={ExternalLink} open={() => void Linking.openURL(href)}>
      <Txt weight={600} style={styles.fill}>
        {children}
      </Txt>
    </FileButton>
  )
}

export function FileList({ files }: { files: FileRef[] }) {
  const { shown, open, problem, setProblem } = useOpenFile()
  if (!files.length) return null
  return (
    <View style={{ gap: 8 }}>
      {files.map((file) => (
        <View key={file.id} style={{ gap: 8 }}>
          <FileButton Mark={FileText} open={() => void open(file)}>
            <Txt weight={600} style={styles.fill}>
              {file.name}
            </Txt>
            <Small>{fileSize(file.bytes)}</Small>
          </FileButton>
          {shown?.id === file.id &&
            (/^(video|audio)\//.test(file.kind) ? (
              <Player
                src={shown.src}
                captions={shown.captions}
                name={file.name}
                sound={file.kind.startsWith('audio/')}
                failed={() => setProblem('This cannot play here. Open the page again.')}
              />
            ) : (
              <Picture src={shown.src} name={file.name} />
            ))}
        </View>
      ))}
      <Problem>{problem}</Problem>
    </View>
  )
}
function Picture({ src, name }: { src: string; name: string }) {
  const [shape, setShape] = useState(4 / 3)
  return (
    <Image
      source={src}
      // A browser reads the label and a phone the alt text.
      alt={name}
      accessibilityLabel={name}
      contentFit="contain"
      // A student's work stays off the phone's storage.
      cachePolicy="memory"
      onLoad={({ source }) => source.height && setShape(source.width / source.height)}
      style={{ width: '100%', aspectRatio: shape, borderRadius: 18 }}
    />
  )
}

// Two or three choices with a pill that slides to the chosen one.
export function Segments<T extends string>({
  label,
  options,
  value,
  choose,
}: {
  label: string
  options: { value: T; label: string }[]
  value: T
  choose: (value: T) => void
}) {
  const at = options.findIndex((x) => x.value === value)
  const { width, measure, place } = useSlide(at, options.length, 8)
  return (
    <View role="group" aria-label={label} style={styles.segments} onLayout={measure}>
      <Animated.View style={[styles.slider, { width, transform: [{ translateX: place }] }]} />
      {options.map((x) => (
        <Press
          key={x.value}
          fade
          state={{ selected: x.value === value }}
          onPress={() => {
            if (x.value !== value) feel.choice()
            choose(x.value)
          }}
          style={styles.segment}
        >
          <Txt
            size={14.5}
            weight={x.value === value ? 700 : 600}
            tone={x.value === value ? color.green : color.muted}
          >
            {x.label}
          </Txt>
        </Press>
      ))}
    </View>
  )
}
// Moves something to one of a few equal places, such as the pill of the menu.
export function useSlide(at: number, places: number, padding: number) {
  const [whole, setWhole] = useState(0)
  const width = Math.max(0, (whole - padding) / places)
  const place = useRef(new Animated.Value(0)).current
  const placed = useRef(false)
  useEffect(() => {
    if (!width) return
    if (!placed.current) place.setValue(at * width)
    else
      Animated.timing(place, {
        toValue: at * width,
        duration: 260,
        easing: easeOut,
        useNativeDriver: installed,
      }).start()
    placed.current = true
  }, [at, width, place])
  const measure = (event: LayoutChangeEvent) => setWhole(event.nativeEvent.layout.width)
  return { width, measure, place }
}

export function Chips({
  options,
  value,
  choose,
  scroll,
}: {
  options: { value: string; label: string }[]
  value?: string
  choose: (value: string) => void
  scroll?: boolean
}) {
  const chips = options.map((x) => {
    const on = x.value === value
    return (
      <Press
        key={x.value}
        state={{ selected: on }}
        onPress={() => {
          if (!on) feel.choice()
          choose(x.value)
        }}
        style={[styles.chip, on && { backgroundColor: color.green }]}
      >
        <Txt size={14.5} weight={600} tone={on ? color.white : color.text}>
          {x.label}
        </Txt>
      </Press>
    )
  })
  return scroll ? (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8 }}
    >
      {chips}
    </ScrollView>
  ) : (
    <View style={styles.chips}>{chips}</View>
  )
}

// Like the chips, but any number of them can be on.
export function Ticks({
  label,
  options,
  values,
  change,
}: {
  label: string
  options: { value: string; label: string }[]
  values: string[]
  change: (values: string[]) => void
}) {
  return (
    <View style={{ gap: 6 }}>
      <Txt size={13.5} weight={600} tone={color.muted}>
        {label}
      </Txt>
      <View role="group" aria-label={label} style={styles.chips}>
        {options.map((x) => {
          const on = values.includes(x.value)
          return (
            <Press
              key={x.value}
              role="checkbox"
              state={{ checked: on }}
              onPress={() => {
                feel.choice()
                change(on ? values.filter((y) => y !== x.value) : [...values, x.value])
              }}
              style={[styles.chip, { gap: 6 }, on && { backgroundColor: color.green }]}
            >
              {on && <Check size={16} strokeWidth={3} color={color.white} />}
              <Txt size={14.5} weight={600} tone={on ? color.white : color.text}>
                {x.label}
              </Txt>
            </Press>
          )
        })}
      </View>
    </View>
  )
}

// A line that opens to show more.
export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const Mark = open ? ChevronDown : ChevronRight
  return (
    <View>
      <Press
        fade
        state={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ alignSelf: 'flex-start', minHeight: 44, gap: 4 }}
      >
        <Txt size={14} weight={600} tone={color.green}>
          {title}
        </Txt>
        <Mark size={16} color={color.green} />
      </Press>
      {open && children}
    </View>
  )
}

// The numbered or ticked circle at the start of a line.
export function Step({
  state,
  children,
}: {
  state: 'done' | 'open' | 'later' | 'right' | 'wrong'
  children: (tone: string) => ReactNode
}) {
  const [backgroundColor, tone] = {
    done: [color.green, color.white],
    open: [color.white, color.green],
    later: [color.soft, color.muted],
    right: [color.tint, color.green],
    wrong: [color.badTint, color.bad],
  }[state]
  return (
    <View
      style={[
        styles.step,
        { backgroundColor },
        state === 'open' && { borderWidth: 2, borderColor: color.green },
      ]}
    >
      {children(tone)}
    </View>
  )
}

export function Score({
  start,
  title,
  sub,
  children,
}: {
  start: ReactNode
  title: string
  sub?: string
  children?: ReactNode
}) {
  return (
    <View style={styles.score}>
      {start}
      <View style={styles.fill}>
        <Txt size={26} weight={800}>
          {title}
        </Txt>
        {!!sub && <Small size={14.5}>{sub}</Small>}
        {children}
      </View>
    </View>
  )
}

// The tick that appears when something important is done.
export function Done({ title, children }: { title: string; children?: ReactNode }) {
  const pop = useRef(new Animated.Value(0)).current
  useEffect(() => {
    feel.done()
    Animated.timing(pop, {
      toValue: 1,
      duration: 320,
      delay: 120,
      easing: easeOut,
      useNativeDriver: installed,
    }).start()
  }, [pop])
  return (
    <View style={styles.done}>
      <Animated.View
        style={[
          styles.tick,
          {
            opacity: pop,
            transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
          },
        ]}
      >
        <Check size={36} strokeWidth={3.5} color={color.white} />
      </Animated.View>
      <Heading size={22} weight={800} style={styles.center}>
        {title}
      </Heading>
      {children && <Note style={styles.center}>{children}</Note>}
    </View>
  )
}

// Runs one change at a time and keeps what went wrong for the screen to show.
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setProblem('')
    try {
      await task()
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, problem, setProblem, run }
}

// A page without a menu, such as while the app loads.
export function Alone({ children }: { children: ReactNode }) {
  const { height } = useWindowDimensions()
  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.alone, { minHeight: height }]}>
      {children}
    </ScrollView>
  )
}

export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  alone: { justifyContent: 'center', paddingVertical: 24, paddingHorizontal: 16, gap: 14 },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 52,
    overflow: 'hidden',
    borderBottomLeftRadius: 38,
    borderBottomRightRadius: 38,
  },
  scene: { position: 'absolute', right: 0, bottom: 0 },
  top: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bar: { position: 'absolute', top: 0, right: 0, left: 0, zIndex: 1 },
  barFill: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#0d5b42',
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
  },
  barRow: { position: 'absolute', right: 20, left: 20 },
  barTitle: { flex: 1, alignItems: 'center', paddingHorizontal: 12 },
  logo: {
    width: 50,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.white,
  },
  me: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: color.white,
    backgroundColor: color.tint,
  },
  dot: {
    position: 'absolute',
    top: -5,
    right: -5,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: color.green,
    backgroundColor: color.orange,
  },
  title: { letterSpacing: -0.5 },
  switch: { flexGrow: 0, marginTop: 12, marginHorizontal: -20 },
  names: { gap: 8, paddingHorizontal: 20 },
  name: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.38)',
    borderRadius: 999,
    backgroundColor: 'rgba(12, 88, 63, 0.72)',
  },
  cards: { marginTop: -36, paddingHorizontal: 16, gap: 14 },
  card: {
    padding: 18,
    borderRadius: 30,
    backgroundColor: color.white,
    boxShadow: shadow,
    gap: 10,
  },
  cardTop: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  empty: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 22 },
  center: { textAlign: 'center' },
  wide: { alignSelf: 'stretch' },
  fill: { flex: 1 },
  pill: { flexShrink: 0, paddingVertical: 2, paddingHorizontal: 10, borderRadius: 999 },
  list: { marginVertical: -8 },
  rule: { borderTopWidth: 1, borderTopColor: color.line },
  row: {
    minHeight: 60,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 12,
  },
  rowText: { flex: 1, gap: 1 },
  initial: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.tint,
  },
  meter: {
    height: 8,
    marginTop: 6,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: color.track,
  },
  bone: { height: 14, borderRadius: 7, backgroundColor: color.track },
  problem: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: color.badTint,
  },
  file: {
    minHeight: 46,
    paddingVertical: 10,
    paddingHorizontal: 15,
    gap: 11,
    borderRadius: 18,
    backgroundColor: color.tint,
  },
  segments: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 999,
    backgroundColor: color.track,
  },
  slider: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    left: 4,
    borderRadius: 999,
    backgroundColor: color.white,
    boxShadow: '0px 2px 8px rgba(15, 27, 51, 0.12)',
  },
  segment: { flex: 1, minHeight: 44 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 44,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: color.soft,
  },
  step: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  score: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  done: { alignItems: 'center', gap: 6, paddingTop: 4, paddingBottom: 8 },
  tick: {
    width: 92,
    height: 92,
    marginBottom: 10,
    borderWidth: 13,
    borderColor: color.tint,
    borderRadius: 46,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.green,
  },
})
