'use client'
import { useState, type ComponentProps } from 'react'

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

// The words a person sees beside the field, without hints or the controls inside the label.
function fieldName(field: Field, control?: HTMLElement | null) {
  const label = (field.labels?.[0] ?? field.closest('label'))?.cloneNode(true) as
    HTMLElement | undefined
  label?.querySelectorAll('input, select, textarea, button, small').forEach((el) => el.remove())
  return (
    label?.textContent?.replace(/\s+/g, ' ').trim() || control?.getAttribute('aria-label') || ''
  )
}

function problem(field: Field, control?: HTMLElement | null) {
  const { validity, validationMessage } = field
  if (validity.patternMismatch && field.dataset.patternMessage) return field.dataset.patternMessage
  const name = fieldName(field, control)
  // Messages written for one field, and the tick box message, already say what to do.
  if (!name || validity.customError || field.type === 'checkbox' || field.type === 'radio')
    return validationMessage
  if (validity.valueMissing)
    return `${field instanceof HTMLSelectElement || field.type === 'file' ? 'Choose' : 'Fill in'} ${name}.`
  return `${name}: ${validationMessage}`
}

// Keep HTML constraints while displaying feedback in the same theme as the form.
export function Form({ children, onSubmit, onInput, ...props }: ComponentProps<'form'>) {
  const [error, setError] = useState('')
  return (
    <form
      {...props}
      noValidate
      onInput={(event) => {
        setError('')
        onInput?.(event)
      }}
      onChange={() => setError('')}
      onSubmit={(event) => {
        const field = event.currentTarget.querySelector<Field>(
          'input:invalid, textarea:invalid, select:invalid',
        )
        if (field) {
          event.preventDefault()
          const control =
            field instanceof HTMLSelectElement
              ? field.parentElement?.querySelector<HTMLElement>('[role="combobox"]')
              : field
          control?.focus()
          setError(problem(field, control))
          return
        }
        setError('')
        onSubmit?.(event)
      }}
    >
      {error && <div role="alert">{error}</div>}
      {children}
    </form>
  )
}
