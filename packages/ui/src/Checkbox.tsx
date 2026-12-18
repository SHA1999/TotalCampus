'use client'
import * as Radix from '@radix-ui/react-checkbox'
import { Check } from 'lucide-react'
import type { ComponentProps } from 'react'

export function Checkbox(props: ComponentProps<typeof Radix.Root>) {
  return (
    <Radix.Root className="checkbox" {...props}>
      <Radix.Indicator>
        <Check size={14} strokeWidth={3} />
      </Radix.Indicator>
    </Radix.Root>
  )
}
