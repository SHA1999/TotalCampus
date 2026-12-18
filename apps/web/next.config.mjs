import { shellConfig } from '../../packages/workspace/zones.mjs'

// A product's first Webpack compilation can exceed the default 30-second proxy timeout.
export default {
  ...shellConfig,
  experimental: {
    ...shellConfig.experimental,
    ...(process.env.NODE_ENV === 'development' ? { proxyTimeout: 180000 } : {}),
  },
}
