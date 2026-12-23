import type { ReactNode } from 'react'
import { KeyboardAvoidingView, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { school } from '../screens/art'
import { Heading, Txt } from '../screens/basics'
import { Header, Logo, styles } from '../screens/ui'
import { color, installed } from '../theme'

// The green page around the school code and the sign-in.
export function Welcome({
  title,
  sub,
  children,
}: {
  title: string
  sub: string
  children: ReactNode
}) {
  const { bottom } = useSafeAreaInsets()
  return (
    <KeyboardAvoidingView behavior="padding" enabled={installed} style={styles.page}>
      <ScrollView
        role="main"
        contentContainerStyle={{ paddingBottom: 24 + bottom }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Header scene={school}>
          <View style={styles.top}>
            <Logo />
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
        </Header>
        <View style={styles.cards}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
