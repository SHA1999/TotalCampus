import type { Metadata, Viewport } from 'next'
import { MobileApp } from '../../features/mobile/MobileApp'

export const metadata: Metadata = {
  title: 'CampusWeave',
  description: 'School for parents and students, on the phone.',
  // Installs as its own app that opens on the family screens.
  manifest: '/m/manifest.webmanifest',
}
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f6b4d',
}

export default function Page() {
  return <MobileApp />
}
