import type { ReactNode } from 'react'
import Layout from '@campus/workspace/Layout'

export { metadata } from '@campus/workspace/Layout'

export default function RootLayout({ children }: { children: ReactNode }) {
  return <Layout app="HRMS">{children}</Layout>
}
