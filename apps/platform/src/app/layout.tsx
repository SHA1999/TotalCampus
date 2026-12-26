import type { ReactNode } from 'react'
import Layout from '@campus/workspace/Layout'

import { metadata as shared } from '@campus/workspace/Layout'

export const metadata = { ...shared, title: 'CampusWeave · Owner portal' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return <Layout app="Platform">{children}</Layout>
}
