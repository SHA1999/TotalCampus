import { Linking } from 'react-native'
import { Button, Note } from '../screens/basics'
import { useToken } from '../screens/store'
import { Card, Problem, useAction } from '../screens/ui'
import { turnOnAlerts, usePhoneAlerts } from './push'

// Asks for alerts where they make sense. It shows nothing once they are on, or where they cannot work.
export function TurnOnAlerts({ title, children }: { title: string; children: string }) {
  const state = usePhoneAlerts()
  const token = useToken()
  const { busy, problem, run } = useAction()
  if (state !== 'ask' && state !== 'blocked') return null
  return (
    <Card title={title}>
      <Note>
        {state === 'ask' ? children : 'Alerts are turned off for this app in the phone’s settings.'}
      </Note>
      <Problem>{problem}</Problem>
      {state === 'ask' ? (
        <Button disabled={busy} onPress={() => void run(() => turnOnAlerts(token))}>
          Turn on alerts
        </Button>
      ) : (
        <Button soft onPress={() => void Linking.openSettings()}>
          Open settings
        </Button>
      )}
    </Card>
  )
}
