import { useState } from 'react'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { academicLabel } from '@campus/workspace/features/forms/shared'
import { website } from '../start/server'
import { classOf, usePhone } from './phone'
import { Card, Icon, Initial, Pill, Row, Screen, Sheet } from './ui'

export function ProfileScreen() {
  const { person, child, parent, family, unread, messages, school, go, choose } = usePhone()
  const { account, signOut } = useWorkspace()
  const [details, setDetails] = useState(false)
  return (
    <Screen
      title={person}
      sub={
        parent
          ? school
          : [classOf(child), child.roll && 'roll ' + child.roll].filter(Boolean).join(', ')
      }
    >
      {parent && (
        <Card title={family.children.length > 1 ? 'My children' : 'My child'}>
          <ul className="m-list">
            {family.children.map((x) => (
              <Row
                key={x.id}
                start={<Initial name={x.name} />}
                title={x.name}
                sub={x.active ? classOf(x) : 'Left the school'}
                end={
                  family.children.length > 1 && x.id === child.id ? <Pill>Showing</Pill> : undefined
                }
                open={x.id === child.id ? undefined : () => choose(x.id)}
              />
            ))}
          </ul>
        </Card>
      )}
      <Card label="Menu">
        <ul className="m-list">
          <Row
            start={<Icon name="notices" />}
            title="Alerts"
            sub="Marks, leave, fees and notices"
            end={unread ? <Pill tone="solid">{unread} new</Pill> : undefined}
            open={() => go('alerts')}
          />
          {parent && (
            <Row
              start={<Icon name="messages" />}
              title="Messages"
              sub="Teachers and the school office"
              end={messages ? <Pill tone="solid">{messages} new</Pill> : undefined}
              open={() => go('messages')}
            />
          )}
          {parent && (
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
            sub={parent ? 'Everything in the family portal' : 'Courses and class discussions'}
            open={() => website(parent ? '/portal' : '/lms')}
          />
        </ul>
      </Card>
      <button className="m-button soft" onClick={() => void signOut()}>
        Sign out
      </button>
      {details && (
        <Sheet label="Student details" close={() => setDetails(false)}>
          {(dismiss) => (
            <>
              <h2>{child.name}</h2>
              <dl className="m-facts">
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
                    <div key={String(label)}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
              </dl>
              <p className="m-note">Ask the school office to correct anything that is wrong.</p>
              <button className="m-button" onClick={dismiss}>
                Done
              </button>
            </>
          )}
        </Sheet>
      )}
    </Screen>
  )
}
