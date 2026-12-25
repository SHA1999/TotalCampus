import { View } from 'react-native'
import type { SchoolEntry } from '@campus/contracts'
import { color } from '../theme'
import { Plus } from '../screens/glyphs'
import { Card, Initial, List, Pill, Row, styles } from '../screens/ui'
import { useSchools } from './schools'

// Children can go to different schools. Each keeps its own sign-in, and one is open at a time.
export function SchoolsCard() {
  const { list, open, add } = useSchools()
  if (!add || !list.length) return null
  return (
    <Card title="My schools">
      <List>
        {list.map((x) => (
          <Row
            key={x.code}
            start={<Initial name={x.name} />}
            title={x.name}
            sub={x.signedIn ? 'Code ' + x.code : 'Sign in again'}
            end={x.open && list.length > 1 ? <Pill>Showing</Pill> : undefined}
            open={x.open ? undefined : () => open(x.code)}
          />
        ))}
        <Row
          start={
            <View style={styles.initial}>
              <Plus size={20} color={color.green} />
            </View>
          }
          title="Add another school"
          sub="With the code from its office"
          open={add}
        />
      </List>
    </Card>
  )
}

// The way back to a school where someone is still signed in, before they sign in at the next one.
export function OtherSchools({
  others,
  openSchool,
}: {
  others: SchoolEntry[]
  openSchool: (code: string) => Promise<void>
}) {
  if (!others.length) return null
  return (
    <Card title="Signed in on this phone">
      <List>
        {others.map((x) => (
          <Row
            key={x.code}
            start={<Initial name={x.name} />}
            title={x.name}
            sub={'Code ' + x.code}
            open={() => void openSchool(x.code)}
          />
        ))}
      </List>
    </Card>
  )
}
