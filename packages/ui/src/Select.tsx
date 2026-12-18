'use client'

import * as Radix from '@radix-ui/react-select'
import { Check, ChevronDown, ChevronUp } from 'lucide-react'

type Option = string | { value: string; label: string }
type SelectProps = {
  label?: string
  options: readonly Option[]
  name?: string
  value?: string
  defaultValue?: string
  placeholder?: string
  required?: boolean
  disabled?: boolean
  onChange?: (value: string) => void
}

export function Select({
  label,
  options,
  onChange,
  placeholder,
  defaultValue,
  disabled,
  ...props
}: SelectProps) {
  const items = options.map((option) =>
    typeof option === 'string' ? { value: option, label: option } : option,
  )
  const initial = defaultValue ?? (placeholder ? '' : items[0]?.value)
  return (
    <Radix.Root
      {...props}
      disabled={disabled || !items.length}
      defaultValue={initial}
      onValueChange={onChange}
    >
      <Radix.Trigger className="select-trigger" aria-label={label}>
        <Radix.Value
          placeholder={placeholder ?? items.find((item) => !item.value)?.label ?? 'No options'}
        />
        <Radix.Icon asChild>
          <ChevronDown size={15} />
        </Radix.Icon>
      </Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          position="popper"
          sideOffset={5}
          collisionPadding={10}
          className="select-content"
        >
          <Radix.ScrollUpButton className="select-scroll">
            <ChevronUp size={15} />
          </Radix.ScrollUpButton>
          <Radix.Viewport className="select-viewport">
            {items.map((item) => (
              <Radix.Item key={item.value} value={item.value} className="select-item">
                <Radix.ItemText>{item.label}</Radix.ItemText>
                <Radix.ItemIndicator>
                  <Check size={15} />
                </Radix.ItemIndicator>
              </Radix.Item>
            ))}
          </Radix.Viewport>
          <Radix.ScrollDownButton className="select-scroll">
            <ChevronDown size={15} />
          </Radix.ScrollDownButton>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  )
}
