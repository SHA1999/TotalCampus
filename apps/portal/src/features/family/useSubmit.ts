import { useState, type FormEvent } from 'react'

// One request at a time from a form, with its error.
export function useSubmit() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit =
    (work: (field: (name: string) => string) => Promise<void>) =>
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (busy) return
      const data = new FormData(event.currentTarget)
      setBusy(true)
      setError('')
      try {
        await work((name) => String(data.get(name) ?? ''))
      } catch (err) {
        setError((err as Error).message)
      } finally {
        setBusy(false)
      }
    }
  return { busy, error, setError, submit }
}
