import { useState } from 'react'
import { classLabel, toQuery, type LeadOption } from '@campus/contracts'
import { Select } from '@campus/ui'
import { useQuery, useSettled } from '@campus/workspace/lib/useQuery'

const label = (e: LeadOption) => e.student + ' · ' + classLabel(e.grade) + ' · ' + e.guardian

// Finds a lead by name or phone. "free" leaves out leads that already have a deal.
export function LeadPicker({ lead, free }: { lead?: LeadOption; free: boolean }) {
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<LeadOption | undefined>(lead)
  const search = useSettled(query)
  const { data, error } = useQuery<LeadOption[]>(
    lead ? undefined : 'leads/options' + toQuery({ q: search, free }),
  )
  const found = data ?? []
  // The chosen lead stays in the list while the search changes.
  const options = chosen && !found.some((e) => e.id === chosen.id) ? [chosen, ...found] : found
  return (
    <>
      {!lead && (
        <label className="full">
          Find a lead
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Student, guardian, phone or email"
          />
          {error ? (
            <small role="alert">{error}</small>
          ) : (
            <small>
              {data && !found.length
                ? search
                  ? 'No leads match this search.'
                  : free
                    ? 'All eligible leads already have deals.'
                    : 'No leads yet.'
                : 'The first 20 matches are listed below.'}
            </small>
          )}
        </label>
      )}
      <label className="full">
        Lead
        <Select
          name="lead"
          required
          disabled={!!lead}
          value={chosen?.id ?? ''}
          onChange={(id) => setChosen(options.find((e) => e.id === id))}
          placeholder="Choose a student"
          options={options.map((e) => ({ value: e.id, label: label(e) }))}
        />
      </label>
    </>
  )
}
