// Adapted from shadcn/ui new-york-v4 (see LICENSE-shadcn.md).
import type { ComponentProps } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

export const buttonVariants = cva('', {
  variants: {
    variant: { default: 'primary', secondary: 'secondary', destructive: 'primary destructive' },
  },
  defaultVariants: { variant: 'default' },
})

export function Button({
  className,
  variant = 'default',
  asChild = false,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button'
  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      className={buttonVariants({ variant, className })}
      {...props}
    />
  )
}
