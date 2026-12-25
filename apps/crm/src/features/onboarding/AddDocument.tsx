'use client'
import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import type { DocumentRequirement } from '@campus/contracts'
import { Button, DatePicker } from '@campus/ui'
import { day } from '@campus/workspace/lib/format'

const kinds = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' }

// Puts a file the family handed in or emailed beside the document the case asks for.
export function AddDocument({
  requirement: r,
  replaces,
  disabled,
  add,
}: {
  requirement: DocumentRequirement
  replaces: boolean
  disabled: boolean
  add: (file: File, expires?: string) => Promise<void>
}) {
  const input = useRef<HTMLInputElement>(null)
  const [expires, setExpires] = useState('')
  const [error, setError] = useState('')
  const limit = `${Math.round(r.maxBytes / 100_000) / 10} MB`
  const send = async (file?: File) => {
    if (!file) return
    setError('')
    if (file.size > r.maxBytes) return setError(`This file is too large. The limit is ${limit}.`)
    try {
      await add(file, expires || undefined)
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <span className="onboarding-add">
      {r.needsExpiry && (
        <DatePicker
          label="Expires on"
          spoken={`${r.name} expires on`}
          name={'expires-' + r.id}
          today={day()}
          onEdit={setExpires}
        />
      )}
      <input
        ref={input}
        type="file"
        hidden
        aria-label={`File for ${r.name}`}
        accept={r.formats.map((f) => kinds[f]).join(',')}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          // Lets the same file be chosen again after a refusal.
          event.currentTarget.value = ''
          void send(file)
        }}
      />
      <Button
        type="button"
        variant="secondary"
        disabled={disabled}
        aria-label={`${replaces ? 'Replace' : 'Add file for'} ${r.name}`}
        title={`${r.formats.map((f) => f.toUpperCase()).join(', ')}, up to ${limit}`}
        onClick={() => {
          if (r.needsExpiry && !expires)
            return setError('Enter the date this document expires first.')
          setError('')
          input.current?.click()
        }}
      >
        <Upload size={15} /> {replaces ? 'Replace' : 'Add file'}
      </Button>
      {error && (
        <small role="alert" className="error-text">
          {error}
        </small>
      )}
    </span>
  )
}
