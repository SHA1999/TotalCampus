'use client'
import { useWorkspace } from '../../layouts/workspace'
import './letterhead.css'

// The top of everything a school prints. Lines the school has not filled in are left out.
export function Letterhead() {
  const { name, letterhead: l } = useWorkspace().data
  const contacts = [l.phone && 'Phone: ' + l.phone, l.email, l.website].filter(Boolean).join(' · ')
  const board = [
    l.board && 'Affiliated to ' + l.board,
    l.affiliation && 'Affiliation number ' + l.affiliation,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <header className="letterhead">
      <h1>{name}</h1>
      {board && <p>{board}</p>}
      {l.address && <p>{l.address}</p>}
      {contacts && <p>{contacts}</p>}
    </header>
  )
}
