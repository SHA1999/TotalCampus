'use client'
import { useCallback, useState } from 'react'
import { parentSide, type ParentNames } from '@campus/contracts'
import { Checkbox, Select } from '@campus/ui'
import './families.css'

export type ParentDraft = { name: string; none: boolean }
export const draftParent = (name: string | null | undefined): ParentDraft => ({
  name: name ?? '',
  none: name === '',
})
// Empty for a parent who is not available, and null while nobody has said.
export const parentValue = ({ name, none }: ParentDraft) => (none ? '' : name.trim() || null)

export function ParentName({
  parent,
  value,
  change,
  required,
}: {
  parent: 'mother' | 'father'
  value: ParentDraft
  change: (value: ParentDraft) => void
  required?: boolean
}) {
  const label = parent === 'mother' ? 'Mother’s name' : 'Father’s name'
  return (
    <div className="parent-name">
      <label>
        {label}
        <input
          name={parent + 'Name'}
          required={required && !value.none}
          disabled={value.none}
          minLength={2}
          maxLength={80}
          autoComplete="off"
          value={value.none ? '' : value.name}
          onChange={(event) => change({ ...value, name: event.target.value })}
        />
      </label>
      <label className="check">
        <Checkbox
          aria-label={label + ' is not available'}
          checked={value.none}
          onCheckedChange={(none) => change({ ...value, none: none === true })}
        />
        Not available
      </label>
    </div>
  )
}

export const contactKinds = ['Mother', 'Father', 'Guardian'] as const
export type ContactKind = (typeof contactKinds)[number]
// A lead often says no more than "Parent", so then the form asks who it is.
export const contactKind = (relationship: string): ContactKind | '' =>
  parentSide(relationship) ?? (/^(parent)?$/i.test(relationship.trim()) ? '' : 'Guardian')

type Person = { name: string; relationship: string }
// The mother's and father's names, and who the school contacts first.
export function useParents(start: Partial<ParentNames> | undefined, main?: Person) {
  const kind = contactKind(main?.relationship ?? '')
  const [names, setNames] = useState(() => {
    const names = { mother: draftParent(start?.mother), father: draftParent(start?.father) }
    const side = kind === 'Mother' ? 'mother' : kind === 'Father' ? 'father' : null
    if (side && main?.name && !names[side].name && !names[side].none)
      names[side] = draftParent(main.name)
    return names
  })
  const [contact, setContact] = useState<ContactKind | ''>(kind)
  // The name the school already has for its contact, until it is known whose it is.
  const [known, setKnown] = useState(main?.name ?? '')
  const [guardian, setGuardian] = useState<Person>(
    kind === 'Guardian' && main
      ? { name: main.name, relationship: main.relationship }
      : { name: '', relationship: '' },
  )
  const fill = useCallback((who: ContactKind | '', name: string, replace: boolean) => {
    if (!who || !name) return
    if (who === 'Guardian') setGuardian((g) => (g.name && !replace ? g : { ...g, name }))
    else {
      const side = who === 'Mother' ? 'mother' : 'father'
      setNames((n) => (n[side].name && !replace ? n : { ...n, [side]: { name, none: false } }))
    }
  }, [])
  // A parent who is not available cannot be the contact.
  const kinds = contactKinds.filter(
    (k) => k === 'Guardian' || !names[k === 'Mother' ? 'mother' : 'father'].none,
  )
  const chosen = contact && kinds.includes(contact) ? contact : ''
  const personOf = (kind: ContactKind | ''): Person =>
    kind === 'Mother' || kind === 'Father'
      ? {
          name: parentValue(names[kind === 'Mother' ? 'mother' : 'father']) ?? '',
          relationship: kind,
        }
      : kind
        ? { name: guardian.name.trim(), relationship: guardian.relationship.trim() }
        : { name: known, relationship: 'Parent' }
  return {
    names,
    setName: (side: 'mother' | 'father', value: ParentDraft) =>
      setNames((n) => ({ ...n, [side]: value })),
    kinds,
    contact: chosen as ContactKind | '',
    setContact: (kind: ContactKind) => {
      setContact(kind)
      fill(kind, known, false)
    },
    guardian,
    setGuardian,
    known,
    // Staff recognised the person who has this number.
    recognise: useCallback(
      (name: string) => {
        setKnown(name)
        fill(contact, name, true)
      },
      [contact, fill],
    ),
    personOf,
    values: {
      mother: parentValue(names.mother),
      father: parentValue(names.father),
    } satisfies ParentNames,
  }
}
export type Parents = ReturnType<typeof useParents>

export function GuardianNames({ parents, prefix = '' }: { parents: Parents; prefix?: string }) {
  const { guardian, setGuardian } = parents
  return (
    <>
      <label>
        Guardian’s name
        <input
          name={prefix + 'guardianName'}
          required
          minLength={2}
          maxLength={80}
          autoComplete="off"
          value={guardian.name}
          onChange={(event) => setGuardian({ ...guardian, name: event.target.value })}
        />
      </label>
      <label>
        Relationship to the child
        <input
          name={prefix + 'relationship'}
          required
          maxLength={40}
          placeholder="Grandfather, aunt or legal guardian"
          value={guardian.relationship}
          onChange={(event) => setGuardian({ ...guardian, relationship: event.target.value })}
        />
      </label>
    </>
  )
}

export function ParentFields({ parents }: { parents: Parents }) {
  const { names, setName, kinds, contact, setContact } = parents
  return (
    <>
      <ParentName
        parent="mother"
        required
        value={names.mother}
        change={(value) => setName('mother', value)}
      />
      <ParentName
        parent="father"
        required
        value={names.father}
        change={(value) => setName('father', value)}
      />
      <label>
        Main contact
        <Select
          key={kinds.join()}
          required
          name="contact"
          label="Main contact"
          placeholder="Mother, father or guardian"
          value={contact}
          onChange={(value) => value && setContact(value as ContactKind)}
          options={kinds}
        />
      </label>
      {contact === 'Guardian' && <GuardianNames parents={parents} />}
    </>
  )
}
