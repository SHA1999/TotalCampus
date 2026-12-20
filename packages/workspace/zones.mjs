export const zones = {
  crm: { port: 3001, paths: ['crm', 'admissions', 'access'] },
  erp: { port: 3002, paths: ['erp'] },
  lms: { port: 3003, paths: ['lms'] },
  hrms: { port: 3004, paths: ['hrms'] },
  portal: { port: 3005, paths: ['portal', 'apply'] },
}
const apiPort = Number(process.env.TC_API_PORT || 4010)
const api = { source: '/api/:path*', destination: 'http://127.0.0.1:' + apiPort + '/:path*' }
const common = { devIndicators: false, poweredByHeader: false, experimental: { cpus: 2 } }
export function productConfig(name) {
  return {
    ...common,
    assetPrefix: '/' + name + '-static',
    env: { NEXT_PUBLIC_PRODUCT_PORT: String(zones[name].port) },
    async rewrites() {
      return [api]
    },
  }
}
export const shellConfig = {
  ...common,
  async rewrites() {
    return [
      api,
      ...Object.entries(zones).flatMap(([name, { port, paths }]) =>
        [...paths, name + '-static'].map((prefix) => {
          const source = '/' + prefix + '/:path*'
          return { source, destination: 'http://127.0.0.1:' + port + source }
        }),
      ),
    ]
  },
}
