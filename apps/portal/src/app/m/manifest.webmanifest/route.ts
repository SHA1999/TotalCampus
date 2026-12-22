export const dynamic = 'force-static'

export function GET() {
  return Response.json(
    {
      id: '/m',
      name: 'CampusWeave for families',
      short_name: 'CampusWeave',
      description: 'School for parents and students, on the phone.',
      start_url: '/m',
      scope: '/',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#0f6b4d',
      theme_color: '#0f6b4d',
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        {
          src: '/icons/maskable-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    },
    { headers: { 'Content-Type': 'application/manifest+json' } },
  )
}
