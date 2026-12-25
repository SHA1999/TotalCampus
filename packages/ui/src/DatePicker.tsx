'use client'
import { useId, useRef, useState, type KeyboardEvent } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { DayPicker } from 'react-day-picker'
import { addMonths, format, isValid, parse, parseISO, startOfMonth } from 'date-fns'

const display = 'dd/MM/yyyy'
function readDate(text: string) {
  const mask = /^\d{4}-\d{2}-\d{2}$/.test(text) ? 'yyyy-MM-dd' : display
  const date = parse(text, mask, new Date())
  return isValid(date) && format(date, mask) === text ? date : undefined
}

// Phones show digits only for this field, so the slashes are added while the date is typed.
function typed(next: string, before: string) {
  if (next.length <= before.length) return next
  if (/^\d{8}$/.test(next) && !readDate(next))
    return `${next.slice(0, 2)}/${next.slice(2, 4)}/${next.slice(4)}`
  return /^(\d{2}|\d{1,2}\/\d{2})$/.test(next) ? next + '/' : next.replace(/\/{2,}/g, '/')
}
// 4/2/2015 is read as 04/02/2015.
const padded = (text: string) =>
  text.replace(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
    (_, d: string, m: string, y: string) => `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`,
  )

type DateProps = {
  label: string
  name: string
  defaultValue?: string | null
  today: string
  // The last day that can be chosen, as YYYY-MM-DD.
  max?: string
  // A date of birth: starts with the years and stops at today.
  birth?: boolean
  // What screen readers say, where the label alone does not tell two dates apart.
  spoken?: string
  required?: boolean
  disabled?: boolean
  // Called with each complete date, as YYYY-MM-DD.
  onChange?: (day: string) => void
  // Called on every edit, with nothing while the date is not complete.
  onEdit?: (day: string) => void
}
const months = Array.from({ length: 12 }, (_, i) => format(new Date(2000, i, 1), 'MMM'))

// Years or months as a grid. The arrow keys move through it, as they do through the days.
function Choices({
  label,
  options,
  start,
  chosen,
  onChoose,
}: {
  label: string
  options: { value: number; text: string; disabled?: boolean }[]
  // Where the grid opens, and what the field already holds.
  start: number
  chosen?: number
  onChoose: (value: number) => void
}) {
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[event.key]
    if (!step) return
    event.preventDefault()
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>('button:enabled')]
    all[all.indexOf(document.activeElement as HTMLElement) + step]?.focus()
  }
  return (
    <div className="calendar-choices" role="group" aria-label={label} onKeyDown={move}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={o.disabled}
          aria-pressed={o.value === chosen}
          ref={(el) => {
            // Opens at the year or month in use.
            if (el && o.value === start && !el.parentElement?.contains(document.activeElement)) {
              el.scrollIntoView({ block: 'center' })
              el.focus()
            }
          }}
          onClick={() => onChoose(o.value)}
        >
          {o.text}
        </button>
      ))}
    </div>
  )
}

export function DatePicker({
  label,
  name,
  defaultValue,
  today,
  max,
  birth,
  spoken,
  required,
  disabled,
  onChange,
  onEdit,
}: DateProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(() =>
    defaultValue ? format(parseISO(defaultValue), display) : '',
  )
  const selected = readDate(text)
  const current = parseISO(today)
  const last = max ? parseISO(max) : birth ? current : undefined
  const [month, setMonth] = useState(() => startOfMonth(selected ?? current))
  const [view, setView] = useState<'days' | 'months' | 'years'>('days')
  const year = month.getFullYear()
  const thisYear = current.getFullYear()
  const newest = Math.max(last?.getFullYear() ?? thisYear + 10, year)
  const oldest = Math.min(thisYear - (birth ? 100 : 30), year)
  const years = Array.from({ length: newest - oldest + 1 }, (_, i) => newest - i)

  function show(next: boolean) {
    if (next) {
      setMonth(startOfMonth(selected ?? last ?? current))
      setView(birth && !selected ? 'years' : 'days')
    }
    setOpen(next)
  }
  function update(next: string) {
    const date = readDate(next)
    const late = !!date && !!last && date > last
    input.current?.setCustomValidity(
      next && !date
        ? 'Enter a valid date in DD/MM/YYYY format.'
        : late
          ? `${spoken ?? label} cannot be after ${format(last, display)}.`
          : '',
    )
    setText(next)
    const value = date && !late ? format(date, 'yyyy-MM-dd') : ''
    if (value) onChange?.(value)
    onEdit?.(value)
  }
  function choose(date?: Date) {
    update(date ? format(date, display) : '')
    // Tell the form, which clears its message on input just as it does for typing.
    input.current?.dispatchEvent(new Event('input', { bubbles: true }))
    setOpen(false)
  }
  const spokenLabel = (spoken ?? label).toLowerCase()
  return (
    <div className="date-field">
      <label htmlFor={id}>{label}</label>
      <input
        type="hidden"
        name={name}
        disabled={disabled}
        value={selected ? format(selected, 'yyyy-MM-dd') : ''}
      />
      <Popover.Root open={open} onOpenChange={show}>
        <Popover.Anchor asChild>
          <div className="date-control">
            <input
              id={id}
              ref={input}
              placeholder="DD/MM/YYYY"
              aria-label={spoken}
              inputMode="numeric"
              autoComplete="off"
              value={text}
              disabled={disabled}
              required={required}
              onChange={(event) => update(typed(event.target.value, text))}
              onBlur={() => {
                const date = readDate(padded(text))
                if (date && format(date, display) !== text) update(format(date, display))
              }}
              onKeyDown={(event) => {
                if (event.altKey && event.key === 'ArrowDown') {
                  event.preventDefault()
                  show(true)
                }
              }}
            />
            <Popover.Trigger type="button" aria-label={'Choose ' + spokenLabel} disabled={disabled}>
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
            aria-label={(spoken ?? label) + ' calendar'}
          >
            <div className="calendar-heading">
              {view === 'days' && (
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => setMonth(addMonths(month, -1))}
                >
                  <ChevronLeft size={16} />
                </button>
              )}
              <button
                type="button"
                className="calendar-title"
                aria-label={
                  view === 'years'
                    ? 'Back to the days'
                    : `${format(month, 'MMMM yyyy')}, choose a year`
                }
                onClick={() => setView(view === 'years' ? 'days' : 'years')}
              >
                {view === 'years'
                  ? 'Choose the year'
                  : format(month, view === 'months' ? 'yyyy' : 'MMMM yyyy')}
                <ChevronDown size={15} />
              </button>
              {view === 'days' && (
                <button
                  type="button"
                  aria-label="Next month"
                  disabled={!!last && startOfMonth(last) <= month}
                  onClick={() => setMonth(addMonths(month, 1))}
                >
                  <ChevronRight size={16} />
                </button>
              )}
            </div>
            {view === 'years' && (
              <Choices
                key="years"
                label="Year"
                start={year}
                chosen={selected?.getFullYear()}
                options={years.map((y) => ({ value: y, text: String(y) }))}
                onChoose={(y) => {
                  const next = new Date(y, month.getMonth(), 1)
                  setMonth(last && next > last ? startOfMonth(last) : next)
                  setView('months')
                }}
              />
            )}
            {view === 'months' && (
              <Choices
                key="months"
                label="Month"
                start={month.getMonth()}
                chosen={selected?.getFullYear() === year ? selected.getMonth() : undefined}
                options={months.map((text, value) => ({
                  value,
                  text,
                  disabled: !!last && new Date(year, value, 1) > last,
                }))}
                onChoose={(m) => {
                  setMonth(new Date(year, m, 1))
                  setView('days')
                }}
              />
            )}
            {view === 'days' && (
              <DayPicker
                mode="single"
                autoFocus
                hideNavigation
                today={current}
                month={month}
                onMonthChange={setMonth}
                endMonth={last}
                disabled={last && { after: last }}
                selected={selected}
                showOutsideDays
                onSelect={(_, date) => choose(date)}
              />
            )}
            <div className="calendar-actions">
              {!birth && (
                <button type="button" onClick={() => choose(current)}>
                  Today
                </button>
              )}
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
