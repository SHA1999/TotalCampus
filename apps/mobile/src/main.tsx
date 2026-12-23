import './crypto'
import { registerRootComponent } from 'expo'
import { useFonts } from 'expo-font'
import {
  Figtree_400Regular,
  Figtree_500Medium,
  Figtree_600SemiBold,
  Figtree_700Bold,
  Figtree_800ExtraBold,
} from '@expo-google-fonts/figtree'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Start } from './start/Start'
import { color, widest } from './theme'

void SplashScreen.preventAutoHideAsync()

function Main() {
  const [loaded, failed] = useFonts({
    Figtree_400Regular,
    Figtree_500Medium,
    Figtree_600SemiBold,
    Figtree_700Bold,
    Figtree_800ExtraBold,
  })
  const ready = loaded || !!failed
  useEffect(() => {
    if (ready) SplashScreen.hide()
  }, [ready])
  if (!ready) return null
  return (
    <SafeAreaProvider style={styles.page}>
      <StatusBar style="light" />
      <View style={styles.app}>
        <Start />
        <Strip />
      </View>
    </SafeAreaProvider>
  )
}

// Keeps the phone's clock readable when a page scrolls under it.
function Strip() {
  return <View pointerEvents="none" style={[styles.strip, { height: useSafeAreaInsets().top }]} />
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.ground },
  app: { flex: 1, width: '100%', maxWidth: widest, alignSelf: 'center' },
  strip: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: color.top },
})

registerRootComponent(Main)
