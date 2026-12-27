import { Suspense } from 'react'
import { SupportPage } from '../../../features/support/SupportPage'
export default function Page() {
  return (
    <Suspense>
      <SupportPage />
    </Suspense>
  )
}
