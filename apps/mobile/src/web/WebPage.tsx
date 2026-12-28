import { useState } from 'react'
import { ActivityIndicator, Linking, Modal, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import WebView from 'react-native-webview'
import { Heading, Round } from '../screens/basics'
import { X } from '../screens/glyphs'
import { Problem } from '../screens/ui'
import { color } from '../theme'
import { outsideAddress, type WebPageProps } from './page'

// A web page over the whole app, for what cannot be done in the app's own screens.
export function WebPage({ title, source, leave, told, close }: WebPageProps) {
  const insets = useSafeAreaInsets()
  const [problem, setProblem] = useState('')
  return (
    <Modal animationType="slide" onRequestClose={close}>
      <View style={[styles.page, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.bar}>
          <Heading level={1} size={17}>
            {title}
          </Heading>
          <Round soft aria-label="Close" onPress={close}>
            <X size={18} strokeWidth={2.4} color={color.green} />
          </Round>
        </View>
        {!!problem && (
          <View style={styles.problem}>
            <Problem>{problem}</Problem>
          </View>
        )}
        <WebView<object>
          source={source}
          // Every address is judged below. The web view would else open unknown ones by itself.
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={({ url }) => {
            if (leave?.(url)) return false
            if (/^(https?|about|data|blob):/i.test(url)) return true
            // Other addresses belong to apps on the phone, such as a UPI app.
            const app = outsideAddress(url)
            setProblem('')
            if (app)
              Linking.openURL(app).catch(() =>
                setProblem('That app is not on this phone. Choose another way.'),
              )
            return false
          }}
          onMessage={({ nativeEvent }) => told?.(nativeEvent.data)}
          onError={() => setProblem('This page cannot be reached. Close it and try again.')}
          startInLoadingState
          renderLoading={() => (
            <View style={[StyleSheet.absoluteFill, styles.wait]}>
              <ActivityIndicator color={color.green} size="large" />
            </View>
          )}
          // A page that opens another window, such as a bank, uses this one.
          setSupportMultipleWindows={false}
        />
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.white },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 20,
    paddingRight: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  problem: { paddingHorizontal: 20, paddingVertical: 10 },
  wait: { alignItems: 'center', justifyContent: 'center', backgroundColor: color.white },
})
