import type { ReactNode } from 'react'
import type { Branch, PublicBranch } from '@campus/contracts'
import { Select } from '@campus/ui'
import { useWorkspace } from '../../layouts/workspace'

// A school with one branch never sees the word. "several" also counts closed branches, because their
// records still need telling apart.
export function useBranches() {
  const { branches } = useWorkspace().data
  return {
    branches,
    // Where this person can add leads, sections and students.
    open: branches.filter((b) => b.active && b.mine),
    mine: branches.filter((b) => b.mine),
    limited: branches.some((b) => !b.mine),
    several: branches.length > 1,
    name: (id: string | null | undefined) =>
      branches.find((b) => b.id === id)?.name ?? 'Not chosen',
  }
}

// The open branches, and the one a record already has even when it is closed now.
export const branchOptions = (branches: Branch[], current?: string | null) =>
  branches
    .filter((b) => (b.active && b.mine) || b.id === current)
    .map((b) => ({ value: b.id, label: b.active ? b.name : `${b.name} (closed)` }))

export const allBranches = 'All branches'
export function BranchFilter({
  value,
  onChange,
  undecided,
}: {
  value: string
  onChange: (value: string) => void
  // Leads can wait for somebody to choose their branch.
  undecided?: boolean
}) {
  const { mine, several } = useBranches()
  if (!several) return null
  return (
    <Select
      label="Filter branch"
      value={value}
      onChange={onChange}
      options={[
        allBranches,
        ...mine.map((b) => ({ value: b.id, label: b.name })),
        ...(undecided ? [{ value: 'none', label: 'Branch not chosen' }] : []),
      ]}
    />
  )
}

// For a route or a notice, which is for one branch or for all of them.
export function OneOrAllBranches({
  current,
  onChange,
  children,
}: {
  current?: string | null
  onChange?: (branch: string) => void
  children?: ReactNode
}) {
  const { branches, several } = useBranches()
  if (!several) return null
  return (
    <label>
      Branch
      <Select
        name="branch"
        label="Branch"
        defaultValue={current ?? ''}
        onChange={onChange}
        options={[{ value: '', label: allBranches }, ...branchOptions(branches, current)]}
      />
      {children && <small>{children}</small>}
    </label>
  )
}

// The branch question on a form that families open without signing in.
export function PublicBranchField({ branches }: { branches: PublicBranch[] }) {
  if (branches.length < 2) return null
  return (
    <label className="full">
      Branch
      <Select
        name="branch"
        label="Branch"
        required
        placeholder="Select branch"
        options={branches.map((b) => ({
          value: b.id,
          label: b.address ? `${b.name}, ${b.address}` : b.name,
        }))}
      />
    </label>
  )
}
