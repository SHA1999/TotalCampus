import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { academicLabel } from '@campus/workspace/lib/format'
import { color } from '../theme'
import { useSchools } from '../start/schools'
import { SchoolsCard } from '../start/SchoolsCard'
import { website } from '../start/server'
import { Button, Heading, Note, Txt } from './basics'
import { classOf, joined, placeOf, usePhone } from './phone'
import { Sheet } from './Sheet'
import { Card, Icon, Initial, List, Pill, Row, Screen } from './ui'

export function ProfileScreen() {
  const { person, child, parent, learning, family, unread, messages, school, go, choose } =
    usePhone()
  const { account, signOut } = useWorkspace()
  const several = useSchools().list.length > 1
  const [details, setDetails] = useState(false)
  return (
    <Screen
      title={person}
      sub={parent ? school : joined([classOf(child), child.roll && 'roll ' + child.roll])}
    >
      {parent && (
        <Card title={family.children.length > 1 ? 'My children' : 'My child'}>
          <List>
            {family.children.map((x) => (
              <Row
                key={x.id}
                start={<Initial name={x.name} />}
                title={x.name}
                sub={placeOf(x)}
                end={
                  family.children.length > 1 && x.id === child.id ? <Pill>Showing</Pill> : undefined
                }
                open={x.id === child.id ? undefined : () => choose(x.id, 'profile')}
              />
            ))}
          </List>
        </Card>
      )}
      <Card label="Menu">
        <List>
          <Row
            start={<Icon name="notices" />}
            title="Alerts"
            sub="Marks, leave, fees and notices"
            end={unread ? <Pill tone="solid">{`${unread} new`}</Pill> : undefined}
            open={() => go('alerts')}
          />
          {parent && (
            <Row
              start={<Icon name="messages" />}
              title="Messages"
              sub="Teachers and the school office"
              end={messages ? <Pill tone="solid">{`${messages} new`}</Pill> : undefined}
              open={() => go('messages')}
            />
          )}
          {parent && learning && (
            <Row
              start={<Icon name="lessons" />}
              title="Lessons"
              sub="What the class is learning"
              open={() => go('lessons')}
            />
          )}
          <Row
            start={<Icon name="attendance" />}
            title={parent ? 'Student details' : 'My details'}
            sub={'Admission ' + child.admissionNo}
            open={() => setDetails(true)}
          />
          <Row
            start={<Icon name="arrival" />}
            title="Sign-in and password"
            sub="Your account"
            open={account}
          />
          <Row
            start={<Icon name="timetable" />}
            title="Open the full website"
            sub={
              parent || !learning
                ? 'Everything in the family portal'
                : 'Courses and class discussions'
            }
            open={() => website(parent || !learning ? '/portal' : '/lms')}
          />
        </List>
      </Card>
      <SchoolsCard />
      <Button soft onPress={() => void signOut()}>
        {several ? 'Sign out of ' + school : 'Sign out'}
      </Button>
      {details && (
        <Sheet label="Student details" close={() => setDetails(false)}>
          {(dismiss) => (
            <>
              <Heading size={22} weight={800}>
                {child.name}
              </Heading>
              <View>
                {[
                  ['School', school],
                  ['Class', classOf(child)],
                  ['Roll number', child.roll],
                  ['Admission number', child.admissionNo],
                  ['Year', child.year && academicLabel(child.year)],
                  ['You are', child.relationship],
                ]
                  .filter(([, value]) => value)
                  .map(([label, value]) => (
                    <View key={String(label)} accessible style={styles.fact}>
                      <Txt tone={color.muted}>{label}</Txt>
                      <Txt weight={600} style={styles.value}>
                        {value}
                      </Txt>
                    </View>
                  ))}
              </View>
              <Note>Ask the school office to correct anything that is wrong.</Note>
              <Button onPress={() => dismiss()}>Done</Button>
            </>
          )}
        </Sheet>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  fact: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  value: { flex: 1, textAlign: 'right' },
})
