import { useState } from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { Check, ChevronLeft, ChevronRight, Video } from './glyphs'
import type { Learning, Lecture } from '@campus/contracts'
import {
  addDays,
  count,
  dayName,
  joinable,
  lectureState,
  minutesBetween,
  useNow,
} from '@campus/workspace/lib/lectures'
import { color } from '../theme'
import { Button, Fill, Press, Round, Small, Txt } from './basics'
import { firstName, joined, longDay, shortDay, time, usePhone } from './phone'
import { useData } from './store'
import { Card, Empty, FileList, OutsideLink, Pending, Pill, Screen } from './ui'

export function TimetableScreen() {
  const { child, parent, record } = usePhone()
  const now = useNow()
  const [week, setWeek] = useState<string>()
  const [picked, setPicked] = useState<string>()
  const { data, error, reload } = useData<Learning>(
    `learning/students/${child.id}${week ? '?week=' + week : ''}`,
  )
  const monday = data?.week.monday ?? week
  const days = monday ? [...record.days].sort().map((x) => addDays(monday, x - 1)) : []
  const shown = days.find((x) => x === picked) ?? days.find((x) => x === now.day) ?? days[0]
  const turn = (by: number) => {
    setPicked(undefined)
    setWeek(addDays(monday!, by * 7))
  }
  return (
    <Screen
      title="Timetable"
      perChild
      sub={(parent ? firstName(child.name) + ', ' : '') + longDay(shown ?? now.day)}
    >
      {!monday ? (
        <Pending error={error} reload={reload} />
      ) : (
        <>
          <Card label="Choose a day" style={styles.week}>
            <View style={styles.weekTop}>
              <Round soft aria-label="Previous week" onPress={() => turn(-1)}>
                <ChevronLeft size={19} color={color.green} />
              </Round>
              <Txt weight={700}>Week of {shortDay(monday)}</Txt>
              <Round soft aria-label="Next week" onPress={() => turn(1)}>
                <ChevronRight size={19} color={color.green} />
              </Round>
            </View>
            <View style={styles.days}>
              {days.map((x) => {
                const on = x === shown
                return (
                  <Press
                    key={x}
                    aria-label={longDay(x)}
                    state={{ selected: on }}
                    onPress={() => setPicked(x)}
                    style={[styles.day, x === now.day && !on && styles.today]}
                  >
                    {on && (
                      <View style={styles.dayFill}>
                        <Fill />
                      </View>
                    )}
                    <Small tone={on ? color.mint : color.muted}>{dayName(x).slice(0, 3)}</Small>
                    <Txt size={18} weight={800} tone={on ? color.white : color.text}>
                      {Number(x.slice(8))}
                    </Txt>
                  </Press>
                )
              })}
            </View>
          </Card>
          {!data ? (
            <Pending error={error} reload={reload} />
          ) : (
            <Day
              lectures={data.week.lectures.filter((x) => x.day === shown)}
              closed={data.week.closed.find((x) => x.day === shown)?.name}
              now={now}
            />
          )}
        </>
      )}
    </Screen>
  )
}

function Day({
  lectures,
  closed,
  now,
}: {
  lectures: Lecture[]
  closed?: string
  now: { day: string; time: string }
}) {
  if (!lectures.length)
    return <Empty icon="timetable">{closed ? `School is closed: ${closed}.` : 'No classes.'}</Empty>
  const current = lectures.some((x) => x.day === now.day && lectureState(x, now) === 'Now')
  const next = lectures.find((x) => x.day === now.day && lectureState(x, now) === 'Later')
  return (
    <Card label="Classes" style={{ gap: 0 }}>
      <View role="list">
        {lectures.map((x) => {
          const state = lectureState(x, now)
          const today = x.day === now.day
          const on = today && state === 'Now'
          const lit = on || (x === next && !current)
          return (
            <View key={x.period} role="listitem" style={[styles.lecture, lit && styles.lit]}>
              <Txt
                weight={700}
                tone={lit ? color.green : color.muted}
                style={{ width: 46 }}
                maxFontSizeMultiplier={1.15}
              >
                {x.starts ? time(x.starts).replace(/ [ap]m$/, '') : 'P' + x.period}
              </Txt>
              <View style={{ flex: 1, gap: 3 }}>
                <Txt weight={600}>{x.subject}</Txt>
                <Small>{joined([x.teacher, x.room]) || 'Room not set'}</Small>
                {!!x.topic && x.topic !== x.subject && <Txt>{x.topic}</Txt>}
                {!!x.note && <Txt>{x.note}</Txt>}
                {on && <Small>{count(minutesBetween(now.time, x.ends!), 'minute')} left</Small>}
                {joinable(x, now) && (
                  <Button
                    small
                    role="link"
                    aria-label={`Join ${x.subject}, period ${x.period}`}
                    icon={<Video size={16} color={color.white} />}
                    onPress={() => void Linking.openURL(x.join!)}
                    style={{ marginTop: 6 }}
                  >
                    Join class
                  </Button>
                )}
                {!!x.recording && <OutsideLink href={x.recording}>Watch the recording</OutsideLink>}
                <FileList files={x.files} />
              </View>
              <View style={{ alignSelf: 'center' }}>
                {on ? (
                  <Pill tone="solid">Now</Pill>
                ) : x === next ? (
                  <Pill tone="solid">Next</Pill>
                ) : (
                  today &&
                  state === 'Finished' && (
                    <View role="img" aria-label="Finished">
                      <Check size={19} color={color.green} />
                    </View>
                  )
                )}
              </View>
            </View>
          )
        })}
      </View>
    </Card>
  )
}

const styles = StyleSheet.create({
  week: { paddingVertical: 12, paddingHorizontal: 14 },
  weekTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  days: { flexDirection: 'row', gap: 6 },
  day: {
    flex: 1,
    flexDirection: 'column',
    gap: 1,
    paddingVertical: 8,
    borderWidth: 2,
    borderColor: color.soft,
    borderRadius: 18,
    backgroundColor: color.soft,
  },
  today: { borderColor: color.green },
  dayFill: {
    position: 'absolute',
    top: -2,
    right: -2,
    bottom: -2,
    left: -2,
    overflow: 'hidden',
    borderRadius: 18,
  },
  lecture: {
    flexDirection: 'row',
    gap: 14,
    marginHorizontal: -8,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 18,
  },
  lit: { backgroundColor: color.tint },
})
