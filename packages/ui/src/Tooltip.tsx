'use client'
import * as Radix from '@radix-ui/react-tooltip'
import type { ReactElement } from 'react'

export function Tooltip({
  children,
  label,
  side,
}: {
  children: ReactElement
  label: string
  side?: 'top' | 'right' | 'bottom' | 'left'
}) {
  return (
    <Radix.Provider delayDuration={400}>
      <Radix.Root>
        <Radix.Trigger asChild>{children}</Radix.Trigger>
        <Radix.Portal>
          <Radix.Content className="tooltip" side={side} sideOffset={6} collisionPadding={8}>
            {label}
            <Radix.Arrow />
          </Radix.Content>
        </Radix.Portal>
      </Radix.Root>
    </Radix.Provider>
  )
}
