import type { MetadataRoute } from 'next'

// Lets staff and families install CampusWeave on a phone or computer like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'CampusWeave',
    short_name: 'CampusWeave',
    description: 'Admissions, students, fees and learning in one school workspace.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#09090b',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'CRM leads', url: '/crm' },
      { name: 'Admissions', url: '/admissions' },
    ],
  }
}
