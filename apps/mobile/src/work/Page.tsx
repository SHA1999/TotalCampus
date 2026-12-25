import type { ReactNode } from 'react'
import { RefreshControl, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useState } from 'react'
import { color, installed } from '../theme'
import { Heading, Round, Txt } from '../screens/basics'
import { LogOut } from '../screens/glyphs'
import { useStore } from '../screens/store'
import { Header, Logo, SideSwitch, styles } from '../screens/ui'
import { SchoolsCard } from '../start/SchoolsCard'

// A page for drivers and staff. They have few screens, so there is no menu.
export function Page({
  title,
  sub,
  signOut,
  children,
}: {
  title: string
  sub: string
  signOut: () => Promise<void>
  children: ReactNode
}) {
  const { top, bottom } = useSafeAreaInsets()
  const store = useStore()
  const [pulling, setPulling] = useState(false)
  const pull = async () => {
    setPulling(true)
    await store.refresh()
    setPulling(false)
  }
  return (
    <ScrollView
      role="main"
      style={styles.page}
      contentContainerStyle={{ paddingBottom: 24 + bottom }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        installed ? (
          <RefreshControl
            refreshing={pulling}
            onRefresh={() => void pull()}
            progressViewOffset={top}
            colors={[color.green]}
            tintColor={color.green}
          />
        ) : undefined
      }
    >
      <Header>
        <View style={styles.top}>
          <Logo />
          <Round aria-label="Sign out" onPress={() => void signOut()}>
            <LogOut size={20} color={color.white} />
          </Round>
        </View>
        <Heading
          level={1}
          size={26}
          weight={800}
          tone={color.white}
          numberOfLines={2}
          style={[styles.title, { marginTop: 12, marginRight: 84 }]}
        >
          {title}
        </Heading>
        <Txt size={14.5} tone={color.mint} style={{ marginTop: 5, marginRight: 96 }}>
          {sub}
        </Txt>
        <SideSwitch />
      </Header>
      <View style={styles.cards}>
        {children}
        <SchoolsCard />
      </View>
    </ScrollView>
  )
}
