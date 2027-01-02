import type { ReactNode } from 'react'
import Layout from '@campus/workspace/Layout'

import { metadata as shared } from '@campus/workspace/Layout'

export const metadata = {
  ...shared,
  title: { default: 'CampusWeave · Owner portal', template: '%s · CampusWeave owner portal' },
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return <Layout app="Platform">{children}</Layout>
}
