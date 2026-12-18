'use client'

import { Button } from '@campus/ui'

export default function PageError() {
  return (
    <div role="alert">
      This screen could not load. Check your connection and try again.
      <Button variant="secondary" onClick={() => window.location.reload()}>
        Reload page
      </Button>
    </div>
  )
}
