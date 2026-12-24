import { useEffect, useRef } from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import WebView from 'react-native-webview'
import { serverNow } from '../../start/server'
import { fromMap, type MapHandle, type MapProps } from './map'

// The app shows the map page of the school's server in a web view. It needs no map account or key,
// looks the same on Android and iPhone, and also works in Expo Go.
export function MapView({ message, told, ref }: MapProps) {
  const view = useRef<WebView<object>>(null)
  const ready = useRef(false)
  const page = serverNow() + '/m/map/index.html'
  const post = (next: unknown) =>
    view.current?.injectJavaScript(`window.receive(${JSON.stringify(next)});true`)
  if (ref)
    (ref as { current: MapHandle | null }).current = { center: () => post({ type: 'center' }) }
  useEffect(() => {
    if (ready.current) post(message)
  }, [message])
  return (
    // The web view sizes itself inside its own box, so this view makes it fill the page.
    <View style={StyleSheet.absoluteFill}>
      <WebView<object>
        ref={view}
        source={{ uri: page }}
        originWhitelist={['http://*', 'https://*']}
        // Only the map itself opens here. The links of the map makers open in the phone's browser.
        onShouldStartLoadWithRequest={({ url }) => {
          if (url === page || url.startsWith('about:')) return true
          void Linking.openURL(url)
          return false
        }}
        onMessage={({ nativeEvent }) => {
          const heard = fromMap(nativeEvent.data)
          if (heard?.type === 'ready') {
            ready.current = true
            post(message)
          } else if (heard) told(heard.type)
        }}
        onLoadStart={() => void (ready.current = false)}
        onError={() => told('failed')}
        onHttpError={() => told('failed')}
        onRenderProcessGone={() => view.current?.reload()}
        onContentProcessDidTerminate={() => view.current?.reload()}
        overScrollMode="never"
        bounces={false}
        scrollEnabled={false}
        setSupportMultipleWindows={false}
        accessibilityLabel="Map of the bus"
      />
    </View>
  )
}
