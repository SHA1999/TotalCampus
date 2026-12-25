import type { ExpoConfig } from 'expo/config'
import app from './package.json'

const release = process.env.TC_APP_RELEASE === '1'
// Alerts on phones need the file that Firebase makes for the Android app, and a paid Apple account for the
// iPhone app. A build without them works, but does not offer phone alerts.
const googleFile = process.env.TC_APP_GOOGLE_FILE || undefined
const apple = process.env.TC_APP_APPLE_ALERTS === '1'

const config: ExpoConfig = {
  name: 'CampusWeave',
  slug: 'campusweave',
  version: app.version,
  scheme: 'campusweave',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  icon: './assets/icon.png',
  backgroundColor: '#f3f5fa',
  ios: { bundleIdentifier: 'app.campusweave.family', supportsTablet: true },
  android: {
    package: 'app.campusweave.family',
    googleServicesFile: googleFile,
    adaptiveIcon: { foregroundImage: './assets/icon-front.png', backgroundColor: '#ffffff' },
    // The sign-in must not leave the phone in a backup.
    allowBackup: false,
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
  },
  web: { output: 'single', bundler: 'metro' },
  experiments: { baseUrl: '/m' },
  plugins: [
    'expo-font',
    'expo-image',
    // Only a driver is asked, when a trip starts. A trip goes on while the phone is locked, and a
    // notice stays on the phone until it ends. The app never asks to follow a phone at other times.
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'CampusWeave shows families and teachers where the school bus is, from when a driver starts a trip until it ends.',
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
        motionUsagePermission: false,
        isIosBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
    // Dark buttons on the phone's own bar, which lies over a light page.
    ['expo-navigation-bar', { style: 'dark' }],
    [
      'expo-notifications',
      {
        icon: './assets/icon-alert.png',
        color: '#0f6b4d',
        defaultChannel: 'school',
        enableRemoteNotifications: apple,
        mode: release ? 'production' : 'development',
      },
    ],
    'expo-secure-store',
    'expo-video',
    'expo-web-browser',
    [
      'expo-splash-screen',
      { image: './assets/icon-front.png', imageWidth: 200, backgroundColor: '#ffffff' },
    ],
    [
      'expo-build-properties',
      {
        android: {
          buildArchs: ['arm64-v8a', 'x86_64'],
          // A test build may call a demo on this computer over USB. A store build uses https only.
          usesCleartextTraffic: !release,
        },
      },
    ],
  ],
  extra: {
    // The server that holds the school directory. A store build must name the public one.
    server: process.env.TC_APP_SERVER || 'http://127.0.0.1:3000',
    // `pnpm start:wifi` only: the address that Expo runs on also passes calls to the demo.
    wifi: process.env.TC_APP_WIFI === '1',
    // Test builds can be pointed at another server from the school code screen.
    testBuild: !release,
    alerts: [...(googleFile ? ['android'] : []), ...(apple ? ['ios'] : [])],
  },
}
export default config
