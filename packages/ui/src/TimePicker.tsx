'use client'
import { useId, useRef, useState } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { Clock } from 'lucide-react'
import { Choices } from './Choices'

const two = (n: number) => String(n).padStart(2, '0')
// 1 to 5 without am or pm is the afternoon: a school day has no lessons at night.
const afternoon = (hour: number) => hour === 12 || hour < 6

// Reads 9:30, 9.30 am, 930, 3:45 pm and 15:45. Returns HH:MM, or nothing when it is not a time.
export function readTime(text: string) {
  const match = /^(\d{1,2})(?:[:. ]?(\d{2}))?(?::\d{2})?\s*([ap])?\.?(?:m\.?)?$/i.exec(text.trim())
  if (!match) return ''
  const [, digits, minutes = '00', half] = match
  let hour = Number(digits)
  if (Number(minutes) > 59 || hour > 23) return ''
  if (half) {
    if (hour < 1 || hour > 12) return ''
    hour = (hour % 12) + (half.toLowerCase() === 'p' ? 12 : 0)
  } else if (digits.length === 1 && hour > 0 && afternoon(hour)) hour += 12
  return `${two(hour)}:${minutes}`
}
const shown = (time: string) => {
  const [hour, minute] = time.split(':').map(Number)
  return `${hour % 12 || 12}:${two(minute)} ${hour < 12 ? 'AM' : 'PM'}`
}

type TimeProps = {
  label: string
  // For rows whose headings already name the column.
  hideLabel?: boolean
  name?: string
  // HH:MM on the 24 hour clock, as the form sends it.
  defaultValue?: string
  required?: boolean
  disabled?: boolean
  // Called on every edit, with nothing while the time is not complete.
  onChange?: (time: string) => void
}

export function TimePicker({
  label,
  hideLabel,
  name,
  defaultValue,
  required,
  disabled,
  onChange,
}: TimeProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(() => {
    const time = readTime(defaultValue ?? '')
    return time && shown(time)
  })
  const time = readTime(text)
  const [hour, minute] = time ? time.split(':').map(Number) : []
  function update(next: string) {
    const value = readTime(next)
    input.current?.setCustomValidity(
      next.trim() && !value ? 'Enter a valid time, such as 9:30 AM.' : '',
    )
    setText(next)
    onChange?.(value)
  }
  function choose(h: number, m: number) {
    update(shown(`${two(h)}:${two(m)}`))
    // Tell the form, which clears its message on input just as it does for typing.
    input.current?.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const late = hour === undefined ? undefined : hour >= 12
  return (
    <div className="date-field">
      {!hideLabel && <label htmlFor={id}>{label}</label>}
      {name && <input type="hidden" name={name} disabled={disabled} value={time} />}
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Anchor asChild>
          <div className="date-control">
            <input
              id={id}
              ref={input}
              placeholder="9:30 AM"
              aria-label={hideLabel ? label : undefined}
              autoComplete="off"
              value={text}
              disabled={disabled}
              required={required}
              onChange={(event) => update(event.target.value)}
              onBlur={() => {
                if (time) setText(shown(time))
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
              <Clock size={16} />
            </Popover.Trigger>
          </div>
        </Popover.Anchor>
        <Popover.Portal>
          <Popover.Content
            className="calendar clock"
            align="start"
            sideOffset={5}
            collisionPadding={10}
            aria-label={label + ' clock'}
          >
            <p>Hour</p>
            <Choices
              label="Hour"
              start={hour === undefined ? 9 : hour % 12 || 12}
              chosen={hour === undefined ? undefined : hour % 12 || 12}
              options={Array.from({ length: 12 }, (_, i) => ({
                value: i + 1,
                text: String(i + 1),
              }))}
              onChoose={(h) => choose((h % 12) + ((late ?? afternoon(h)) ? 12 : 0), minute ?? 0)}
            />
            <p>Minutes</p>
            <Choices
              label="Minutes"
              chosen={minute}
              options={Array.from({ length: 12 }, (_, i) => ({ value: i * 5, text: two(i * 5) }))}
              onChoose={(m) => choose(hour ?? 9, m)}
            />
            <div className="calendar-actions">
              <div role="group" aria-label="Morning or afternoon">
                {['AM', 'PM'].map((half, i) => (
                  <button
                    key={half}
                    type="button"
                    aria-pressed={late === !!i}
                    onClick={() => choose(((hour ?? (i ? 12 : 9)) % 12) + i * 12, minute ?? 0)}
                  >
                    {half}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setOpen(false)}>
                Done
              </button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
