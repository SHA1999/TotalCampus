import { Suspense } from 'react'
import { SupportPage } from '../../../features/support/SupportPage'

export const metadata = { title: 'Support' }

export default function Page() {
  return (
    <Suspense>
      <SupportPage />
    </Suspense>
  )
}
