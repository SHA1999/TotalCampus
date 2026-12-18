import type { ReactNode } from 'react'
import Layout from '@campus/workspace/Layout'
import '../crm.css'
export default function RootLayout({ children }: { children: ReactNode }) {
  return <Layout app="CRM">{children}</Layout>
}
