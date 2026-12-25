'use client'
import { useEffect, useRef, type KeyboardEvent } from 'react'

// Years, months, hours or minutes as a grid of four columns. The arrow keys move through it.
export function Choices({
  label,
  options,
  start,
  chosen,
  onChoose,
}: {
  label: string
  options: { value: number; text: string; disabled?: boolean }[]
  // Where the grid opens with the keyboard, and what the field already holds.
  start?: number
  chosen?: number
  onChoose: (value: number) => void
}) {
  const grid = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const first = grid.current?.querySelector<HTMLElement>('[data-start]')
    first?.scrollIntoView({ block: 'center' })
    first?.focus()
  }, [])
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[event.key]
    if (!step) return
    event.preventDefault()
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>('button:enabled')]
    all[all.indexOf(document.activeElement as HTMLElement) + step]?.focus()
  }
  return (
    <div ref={grid} className="calendar-choices" role="group" aria-label={label} onKeyDown={move}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={o.disabled}
          aria-pressed={o.value === chosen}
          data-start={o.value === start || undefined}
          onClick={() => onChoose(o.value)}
        >
          {o.text}
        </button>
      ))}
    </div>
  )
}
