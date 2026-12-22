import type { ReactNode } from 'react'
import Layout from '@campus/workspace/Layout'
import '../features/shared/green.css'

export { metadata } from '@campus/workspace/Layout'

export default function RootLayout({ children }: { children: ReactNode }) {
  return <Layout app="LMS">{children}</Layout>
}
