'use client'
import { useState } from 'react'
import { toQuery } from '@campus/contracts'
import { Select } from '@campus/ui'
import { useQuery, useSettled } from '../../lib/useQuery'

type Choice = { value: string; label: string }

// Finds one record in a long list. The server sends the first 20 matches.
export function SearchSelect<T>({
  path,
  label,
  find,
  empty,
  choice,
  name,
  value,
  onChange,
}: {
  path: string
  label: string
  find: string
  empty: string
  choice: (row: T) => Choice
  name?: string
  value?: string
  onChange?: (value: string) => void
}) {
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<Choice>()
  const search = useSettled(query)
  const [address, fixed] = path.split('?')
  const { data, error } = useQuery<T[]>(
    address + toQuery({ ...Object.fromEntries(new URLSearchParams(fixed)), q: search }),
  )
  const found = (data ?? []).map(choice)
  // The chosen record stays in the list while the search changes.
  const options =
    chosen && !found.some((x) => x.value === chosen.value) ? [chosen, ...found] : found
  return (
    <>
      <label className="full">
        {find}
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
        {error ? (
          <small role="alert">{error}</small>
        ) : (
          <small>
            {data && !found.length
              ? search
                ? 'Nothing matches this search.'
                : empty
              : 'The first 20 matches are listed below.'}
          </small>
        )}
      </label>
      <label className="full">
        {label}
        <Select
          name={name}
          label={label}
          required
          placeholder={data ? 'Choose one' : 'Loading…'}
          value={value ?? chosen?.value ?? ''}
          options={options}
          onChange={(next) => {
            setChosen(options.find((x) => x.value === next))
            onChange?.(next)
          }}
        />
      </label>
    </>
  )
}
