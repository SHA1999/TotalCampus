import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { academicLabel, resultOf } from '@campus/workspace/lib/format'
import { color } from '../theme'
import { website } from '../start/server'
import { Button, Note, Txt } from './basics'
import { classOf, firstName, joined, shortDay, times, usePhone } from './phone'
import { Card, Chips, Empty, Icon, List, Meter, Pill, Row, Score, Screen } from './ui'

export function ResultsScreen() {
  const { record, child, parent } = usePhone()
  const [chosen, setChosen] = useState<string>()
  const report = record.reports.find((x) => x.examId === chosen) ?? record.reports[0]
  const card = report?.card
  return (
    <Screen
      title="Results"
      perChild
      sub={joined([parent && firstName(child.name), classOf(child)])}
    >
      {record.reports.length > 1 && (
        <Card label="Choose an exam" style={{ padding: 8 }}>
          <Chips
            scroll
            value={report.examId}
            choose={setChosen}
            options={record.reports.map((x) => ({
              value: x.examId,
              label: `${x.exam} ${academicLabel(x.year)}`,
            }))}
          />
        </Card>
      )}
      {!card ? (
        <Empty icon="results">Report cards appear here when the school publishes them.</Empty>
      ) : (
        <>
          <Card label="Total">
            <Score
              start={<Icon name="results" size={64} />}
              title={`${card.total} of ${card.maximum}`}
              sub={`${card.percent}%, grade ${card.grade}`}
            />
          </Card>
          <Card
            title={report.exam}
            aside={<Pill tone={card.passed ? 'good' : 'warn'}>{resultOf(card)}</Pill>}
          >
            {card.papers.map((x) => (
              <View key={x.subject} style={{ marginBottom: 4 }}>
                <View style={styles.mark}>
                  <Txt weight={600} style={{ flex: 1 }}>
                    {x.subject}
                  </Txt>
                  <Txt>
                    {x.absent
                      ? 'Absent'
                      : x.marks === null
                        ? 'Not marked'
                        : `${x.marks} of ${x.maximum}`}
                  </Txt>
                  {!!x.grade && (
                    <Txt weight={700} tone={color.green} style={styles.grade}>
                      {x.grade}
                    </Txt>
                  )}
                </View>
                <Meter
                  value={x.marks ?? 0}
                  max={x.maximum}
                  label={`Pass mark ${x.pass} of ${x.maximum}`}
                />
              </View>
            ))}
            {/* The website has the printed report card. */}
            <Button soft onPress={() => website('/portal')}>
              Save or print on the website
            </Button>
          </Card>
        </>
      )}
      <Card title="Coming exams">
        {record.papers.length ? (
          <List>
            {record.papers.map((x) => (
              <Row
                key={x.exam + x.subject}
                start={<Icon name="timetable" />}
                title={x.subject}
                sub={`${x.exam}, ${shortDay(x.held)}, ${times(x.starts, x.ends)}`}
              />
            ))}
          </List>
        ) : (
          <Note>No exams planned.</Note>
        )}
      </Card>
    </Screen>
  )
}

const styles = StyleSheet.create({
  mark: { flexDirection: 'row', gap: 12 },
  grade: { minWidth: 26, textAlign: 'right' },
})
