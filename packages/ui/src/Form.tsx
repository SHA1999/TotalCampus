'use client'
import { useRef, useState, type ComponentProps } from 'react'

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

// The words a person sees beside the field, without hints or the controls inside the label.
function fieldName(field: Field, control?: HTMLElement | null) {
  const label = (field.labels?.[0] ?? field.closest('label'))?.cloneNode(true) as
    HTMLElement | undefined
  label
    ?.querySelectorAll('input, select, textarea, button, small, .required-mark')
    .forEach((el) => el.remove())
  return (
    label?.textContent?.replace(/\s+/g, ' ').trim() || control?.getAttribute('aria-label') || ''
  )
}

// "Late fee (₹, optional)" reads as "Late fee" in a sentence. A row's name says which line is meant.
function subject(field: Field, control?: HTMLElement | null) {
  const name = fieldName(field, control)
    .replace(/\s*\([^)]*\)/g, '')
    .trim()
  const line = control?.closest('[role="group"]')?.getAttribute('aria-label') ?? ''
  return name && /\d$/.test(line) ? `${line}: ${name}` : name
}

// Browsers word their own messages differently and in the browser's language, so ours come first.
function problem(field: Field, control?: HTMLElement | null) {
  const { validity, validationMessage } = field
  if (validity.customError) return validationMessage
  if (field.type === 'checkbox' || field.type === 'radio')
    return field.type === 'radio' ? 'Choose one of the options.' : 'Tick the box to continue.'
  const name = subject(field, control) || 'This field'
  if (validity.valueMissing) return `${name} is required.`
  if (validity.patternMismatch)
    return field.dataset.patternMessage || `${name} is not in the right format.`
  if (validity.tooShort && !(field instanceof HTMLSelectElement))
    return `${name} needs at least ${field.minLength} characters.`
  if (validity.tooLong && !(field instanceof HTMLSelectElement))
    return `${name} can have at most ${field.maxLength} characters.`
  if (field instanceof HTMLInputElement) {
    const { min, max, type } = field
    if (validity.badInput)
      return `${name} must be a ${type === 'number' ? 'number' : 'complete ' + (type === 'time' ? 'time' : 'date')}.`
    if (validity.typeMismatch)
      return type === 'email'
        ? `${name} must be an email address, such as name@example.com.`
        : `${name} must be a full web address, such as https://example.com.`
    if (validity.rangeUnderflow || validity.rangeOverflow) {
      if (min && max) return `${name} must be between ${min} and ${max}.`
      return min ? `${name} must be ${min} or more.` : `${name} must be ${max} or less.`
    }
    if (validity.stepMismatch)
      return !field.step || field.step === '1'
        ? `${name} must be a whole number.`
        : `${name} must be in steps of ${field.step}.`
  }
  return `${name}: ${validationMessage}`
}

// Keep HTML constraints while displaying feedback in the same theme as the form.
export function Form({ children, onSubmit, onInput, ...props }: ComponentProps<'form'>) {
  const [error, setError] = useState('')
  const marked = useRef<HTMLElement | null>(null)
  function clear() {
    setError('')
    marked.current?.removeAttribute('aria-invalid')
    marked.current = null
  }
  return (
    <form
      {...props}
      noValidate
      onInput={(event) => {
        clear()
        onInput?.(event)
      }}
      onChange={clear}
      onSubmit={(event) => {
        clear()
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
          if (control) {
            control.setAttribute('aria-invalid', 'true')
            marked.current = control
          }
          setError(problem(field, control))
          return
        }
        onSubmit?.(event)
      }}
    >
      {error && (
        <div role="alert" className="form-error">
          {error}
        </div>
      )}
      {children}
    </form>
  )
}
