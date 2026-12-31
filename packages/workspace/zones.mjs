// A second copy can run beside the usual one on other ports. Use the same value to build and start.
export const webPort = Number(process.env.TC_WEB_PORT || 3000)
export const zones = {
  crm: { port: webPort + 1, paths: ['crm', 'admissions', 'access'] },
  erp: { port: webPort + 2, paths: ['erp'] },
  lms: { port: webPort + 3, paths: ['lms'] },
  hrms: { port: webPort + 4, paths: ['hrms'] },
  portal: { port: webPort + 5, paths: ['portal', 'apply', 'family'] },
  // The company's own portal. Schools never open it.
  platform: { port: webPort + 6, paths: ['platform'] },
}
// The pages of these apps answer only when the server runs them. The school settings and admissions live in
// crm, and applying and family sign-in in portal, so those two are always there.
const optional = { lms: 'LMS', hrms: 'HRMS', platform: 'Platform' }
export const openZones = (apps = process.env.TC_APPS) =>
  Object.keys(zones).filter(
    (name) => !apps || !optional[name] || apps.split(',').includes(optional[name]),
  )
const apiPort = Number(process.env.TC_API_PORT || 4010)
const api = { source: '/api/:path*', destination: 'http://127.0.0.1:' + apiPort + '/:path*' }
const basics = [
  // Browsers ignore this on http, so it only takes effect on a real https address.
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
  { key: 'Permissions-Policy', value: 'geolocation=()' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
]
const common = {
  devIndicators: false,
  poweredByHeader: false,
  // Writing a quiz with AI can take longer than the default 30 seconds.
  experimental: { cpus: 2, proxyTimeout: 120000 },
  async headers() {
    return [
      { source: '/:path*', headers: basics },
      {
        // Schools embed the public enquiry form in their own website. Nothing else may be framed.
        source: '/((?!apply/|m/map/).*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
          },
        ],
      },
      {
        // The map sits in a frame on the phone app page and on the Transport page.
        source: '/m/map/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'",
          },
        ],
      },
      // A driver can share where the bus is from the phone app page as well.
      { source: '/m', headers: [{ key: 'Permissions-Policy', value: 'geolocation=(self)' }] },
    ]
  },
}
export function productConfig(name) {
  return {
    ...common,
    assetPrefix: '/' + name + '-static',
    // CAMPUS_APP names the app in its log lines.
    env: { NEXT_PUBLIC_PRODUCT_PORT: String(zones[name].port), CAMPUS_APP: name },
    async rewrites() {
      return [api]
    },
    // The library took the place of the sample Learning page.
    async redirects() {
      // Admission fees moved into Fee billing with every other bill.
      if (name === 'erp')
        return [{ source: '/erp/fees', destination: '/erp/billing', permanent: false }]
      // Links in messages sent before the sign-in details had a page of their own.
      if (name === 'portal')
        return [
          {
            source: '/apply/:school/activate',
            destination: '/family/:school/details',
            permanent: false,
          },
        ]
      if (name !== 'lms') return []
      return [{ source: '/lms/learning', destination: '/lms/library', permanent: false }]
    },
  }
}
export const shellConfig = {
  ...common,
  env: { CAMPUS_APP: 'web' },
  async rewrites() {
    return [
      api,
      // The phone app is one page of plain files. See apps/mobile.
      { source: '/m', destination: '/m/index.html' },
      ...Object.entries(zones).flatMap(([name, { port, paths }]) =>
        [...paths, name + '-static'].map((prefix) => {
          const source = '/' + prefix + '/:path*'
          return { source, destination: 'http://127.0.0.1:' + port + source }
        }),
      ),
    ]
  },
}
