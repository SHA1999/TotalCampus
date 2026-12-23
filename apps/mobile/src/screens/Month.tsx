import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { ChevronLeft, ChevronRight } from './glyphs'
import { addDays } from '@campus/workspace/lib/lectures'
import { color } from '../theme'
import { Heading, Round, Small } from './basics'

const months = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' })
export const monthName = (month: string) => months.format(new Date(month + '-01T00:00:00Z'))
const turn = (month: string, by: number) => {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + by)
  return date.toISOString().slice(0, 7)
}
export function daysOf(month: string) {
  const days: string[] = []
  for (let day = month + '-01'; day.startsWith(month); day = addDays(day, 1)) days.push(day)
  return days
}

// One month as weeks from Monday to Sunday, with a button to each side.
export function Month({
  month,
  setMonth,
  first,
  last,
  children,
}: {
  month: string
  setMonth: (month: string) => void
  // The months that can be reached.
  first: string
  last: string
  children: (day: string) => ReactNode
}) {
  const days = daysOf(month)
  const lead = (new Date(days[0] + 'T00:00:00Z').getUTCDay() + 6) % 7
  const cells = [...Array<string | null>(lead).fill(null), ...days]
  while (cells.length % 7) cells.push(null)
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.top}>
        <Heading style={{ flex: 1 }}>{monthName(month)}</Heading>
        <Round
          soft
          aria-label="Previous month"
          disabled={month <= first}
          onPress={() => setMonth(turn(month, -1))}
        >
          <ChevronLeft size={19} color={color.green} />
        </Round>
        <Round
          soft
          aria-label="Next month"
          disabled={month >= last}
          onPress={() => setMonth(turn(month, 1))}
        >
          <ChevronRight size={19} color={color.green} />
        </Round>
      </View>
      <View style={styles.week} aria-hidden>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => (
          <View key={x} style={styles.cell}>
            <Small size={12} weight={600} maxFontSizeMultiplier={1.1}>
              {x}
            </Small>
          </View>
        ))}
      </View>
      <View style={{ gap: 5 }}>
        {Array.from({ length: cells.length / 7 }, (_, week) => (
          <View key={week} style={styles.week}>
            {cells.slice(week * 7, week * 7 + 7).map((day, i) => (
              <View key={i} style={styles.cell}>
                {day && children(day)}
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  week: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center' },
})
