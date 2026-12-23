import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'app.campusweave.family',
  appName: 'CampusWeave',
  // The screens are inside the app. They are never loaded from a server.
  webDir: 'dist-app',
  backgroundColor: '#f3f5fa',
  // Tokens and answers must not reach the phone's log.
  loggingBehavior: 'none',
  plugins: { SystemBars: { initialViewportFitValueHint: 'cover' } },
}
export default config
