import { useState } from 'react'
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import type { Notice } from '@campus/contracts'
import { color, shadow, widest } from '../theme'
import { eventCelebration, eventLearning, eventSport } from './art'
import { Button, Heading, Note, Press, Txt } from './basics'
import { CalendarDays } from './glyphs'
import { briefDay, daysBetween, longDay, usePhone } from './phone'
import { Sheet } from './Sheet'

// A school only writes a title and a text, so the drawing follows from the words in the title.
const looks = [
  {
    words: /sport|match|race|athletic|cricket|football|kabaddi|tournament|marathon|yoga/i,
    art: eventSport,
    fill: ['#15875f', color.deep],
  },
  {
    words:
      /science|exhibition|book|reading|quiz|maths|workshop|meeting|orientation|open (day|house)/i,
    art: eventLearning,
    fill: ['#12766f', '#0a4744'],
  },
  { words: /./, art: eventCelebration, fill: ['#c2620f', '#8f3f07'] },
] as const

// Events the school announced that are still to come, the nearest first.
const upcoming = (notices: Notice[], today: string, grade: number) =>
  notices
    .filter(
      (x) =>
        x.kind === 'Event' &&
        (!x.eventOn || x.eventOn >= today) &&
        (x.grade === null || x.grade === grade),
    )
    .sort((a, b) => (a.eventOn ?? '9').localeCompare(b.eventOn ?? '9'))

function when(day: string, today: string) {
  const days = daysBetween(today, day)
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : briefDay(day)
}

// Banners on Home. With more than one event, the edge of the next one shows that they swipe.
export function Events() {
  const { family, child, today } = usePhone()
  const [open, setOpen] = useState<Notice>()
  const { width: screen, fontScale } = useWindowDimensions()
  const page = Math.min(screen, widest)
  const events = upcoming(family.notices, today, child.grade)
  if (!events.length) return null
  const width = page - 32 - (events.length > 1 ? 30 : 0)
  return (
    <View role="region" aria-label="Upcoming events" style={{ gap: 10 }}>
      <Heading style={{ paddingHorizontal: 6 }}>Upcoming events</Heading>
      <ScrollView
        horizontal
        scrollEnabled={events.length > 1}
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={width + gap}
        style={styles.strip}
        contentContainerStyle={styles.cards}
      >
        {events.map((x) => (
          <Press
            key={x.id}
            aria-label={`${x.title}${x.eventOn ? ', ' + when(x.eventOn, today) : ''}`}
            onPress={() => setOpen(x)}
            style={[styles.card, { width }]}
          >
            <Banner event={x} today={today} />
            {/* A short text leaves its second line empty, so all banners have one height. */}
            <View style={[styles.text, { minHeight: 32 + 40 * fontScale }]}>
              <Txt size={14.5} tone={color.muted} numberOfLines={2}>
                {x.body}
              </Txt>
            </View>
          </Press>
        ))}
      </ScrollView>
      {open && (
        <Sheet label={open.title} close={() => setOpen(undefined)}>
          {(dismiss) => (
            <>
              <View style={styles.framed}>
                <Banner event={open} today={today} />
              </View>
              {open.eventOn && <Note>{longDay(open.eventOn)}</Note>}
              <Txt size={16}>{open.body}</Txt>
              <Button onPress={() => dismiss()}>Done</Button>
            </>
          )}
        </Sheet>
      )}
    </View>
  )
}

function Banner({ event, today }: { event: Notice; today: string }) {
  // Room for a title of three lines, also with larger letters.
  const scale = Math.min(largest, Math.max(1, useWindowDimensions().fontScale))
  const look = looks.find((x) => x.words.test(event.title)) ?? looks[2]
  return (
    <LinearGradient
      colors={look.fill}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.banner, { height: 158 * scale }]}
    >
      <Image source={look.art} style={styles.art} contentFit="contain" alt="" />
      <View style={styles.words}>
        <Txt
          size={20}
          weight={800}
          tone={color.white}
          numberOfLines={3}
          maxFontSizeMultiplier={largest}
          style={styles.title}
        >
          {event.title}
        </Txt>
        {event.eventOn && (
          <View style={styles.day}>
            <CalendarDays size={15} strokeWidth={2.2} color={color.text} />
            <Txt size={13} weight={700} maxFontSizeMultiplier={largest}>
              {when(event.eventOn, today)}
            </Txt>
          </View>
        )}
      </View>
    </LinearGradient>
  )
}

const gap = 12
const largest = 1.3
const styles = StyleSheet.create({
  // The strip reaches the edges of the screen, with room for the shadows.
  strip: { marginHorizontal: -16, marginBottom: -28 },
  cards: { gap, paddingHorizontal: 16, paddingBottom: 28 },
  card: {
    flexDirection: 'column',
    alignItems: 'stretch',
    justifyContent: 'flex-start',
    borderRadius: 30,
    backgroundColor: color.white,
    boxShadow: shadow,
  },
  framed: { marginTop: 26, borderRadius: 30, overflow: 'hidden' },
  banner: {
    justifyContent: 'center',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    overflow: 'hidden',
  },
  art: { position: 'absolute', right: 8, bottom: 0, width: 160, height: 150 },
  words: {
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 18,
    paddingLeft: 20,
    marginRight: 164,
  },
  title: { lineHeight: 25, letterSpacing: -0.3 },
  day: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: color.white,
  },
  text: { paddingTop: 14, paddingBottom: 18, paddingHorizontal: 20 },
})
