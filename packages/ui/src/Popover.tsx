'use client'
import * as Radix from '@radix-ui/react-popover'
import type { ReactElement, ReactNode } from 'react'

type PopoverProps = {
  label: string
  trigger: ReactElement
  children: ReactNode
  className?: string
}

// A panel opened by a button. It scrolls when long and closes on Escape or a click elsewhere.
export function Popover({ label, trigger, children, className = '' }: PopoverProps) {
  return (
    <Radix.Root>
      <Radix.Trigger asChild>{trigger}</Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          className={'popover ' + className}
          align="end"
          sideOffset={6}
          collisionPadding={10}
          aria-label={label}
        >
          {children}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  )
}
