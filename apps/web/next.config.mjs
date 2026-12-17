const port = Number(process.env.TC_API_PORT || 4010);
export default {
  devIndicators: false,
  poweredByHeader: false,
  experimental: { cpus: 2 },
  async rewrites() {
    return [{ source: '/api/:path*', destination: 'http://127.0.0.1:' + port + '/:path*' }]
  }
}
