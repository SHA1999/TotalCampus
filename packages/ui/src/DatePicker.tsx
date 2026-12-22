'use client'
import { useId, useRef, useState } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { CalendarDays } from 'lucide-react'
import { DayPicker } from 'react-day-picker'
import { format, isValid, parse, parseISO } from 'date-fns'

const display = 'dd/MM/yyyy'
function readDate(text: string) {
  const mask = /^\d{4}-\d{2}-\d{2}$/.test(text) ? 'yyyy-MM-dd' : display
  const date = parse(text, mask, new Date())
  return isValid(date) && format(date, mask) === text ? date : undefined
}

type DateProps = {
  label: string
  name: string
  defaultValue?: string | null
  today: string
  required?: boolean
  disabled?: boolean
  // Called with each complete date, as YYYY-MM-DD.
  onChange?: (day: string) => void
}

export function DatePicker({
  label,
  name,
  defaultValue,
  today,
  required,
  disabled,
  onChange,
}: DateProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(() =>
    defaultValue ? format(parseISO(defaultValue), display) : '',
  )
  const selected = readDate(text)
  const current = parseISO(today)
  function update(next: string) {
    input.current?.setCustomValidity(
      next && !readDate(next) ? 'Enter a valid date in DD/MM/YYYY format.' : '',
    )
    setText(next)
    const date = readDate(next)
    if (date) onChange?.(format(date, 'yyyy-MM-dd'))
  }
  function choose(date?: Date) {
    update(date ? format(date, display) : '')
    // Tell the form, which clears its message on input just as it does for typing.
    input.current?.dispatchEvent(new Event('input', { bubbles: true }))
    setOpen(false)
  }
  return (
    <div className="date-field">
      <label htmlFor={id}>{label}</label>
      <input
        type="hidden"
        name={name}
        disabled={disabled}
        value={selected ? format(selected, 'yyyy-MM-dd') : ''}
      />
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Anchor asChild>
          <div className="date-control">
            <input
              id={id}
              ref={input}
              placeholder="DD/MM/YYYY"
              autoComplete="off"
              value={text}
              disabled={disabled}
              required={required}
              onChange={(event) => update(event.target.value)}
              onBlur={() => {
                if (selected) update(format(selected, display))
              }}
              onKeyDown={(event) => {
                if (event.altKey && event.key === 'ArrowDown') {
                  event.preventDefault()
                  setOpen(true)
                }
              }}
            />
            <Popover.Trigger
              type="button"
              aria-label={'Choose ' + label.toLowerCase()}
              disabled={disabled}
            >
              <CalendarDays size={16} />
            </Popover.Trigger>
          </div>
        </Popover.Anchor>
        <Popover.Portal>
          <Popover.Content
            className="calendar"
            align="start"
            sideOffset={5}
            collisionPadding={10}
            aria-label={label + ' calendar'}
          >
            <DayPicker
              mode="single"
              autoFocus
              today={current}
              defaultMonth={selected ?? current}
              selected={selected}
              showOutsideDays
              onSelect={(_, date) => choose(date)}
            />
            <div className="calendar-actions">
              <button type="button" onClick={() => choose(current)}>
                Today
              </button>
              {!required && (
                <button type="button" onClick={() => choose()}>
                  Clear
                </button>
              )}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
