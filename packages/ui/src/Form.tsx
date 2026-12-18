'use client'
import { useState, type ComponentProps } from 'react'

// Keep HTML constraints while displaying feedback in the same theme as the form.
export function Form({ children, onSubmit, ...props }: ComponentProps<'form'>) {
  const [error, setError] = useState('')
  return (
    <form
      {...props}
      noValidate
      onInput={() => setError('')}
      onChange={() => setError('')}
      onSubmit={(event) => {
        const field = event.currentTarget.querySelector<
          HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
        >('input:invalid, textarea:invalid, select:invalid')
        if (field) {
          event.preventDefault()
          const control =
            field instanceof HTMLSelectElement
              ? field.parentElement?.querySelector<HTMLElement>('[role="combobox"]')
              : field
          control?.focus()
          setError(
            field.validity.patternMismatch && field.dataset.patternMessage
              ? field.dataset.patternMessage
              : field.validationMessage,
          )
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
