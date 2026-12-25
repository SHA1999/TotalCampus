'use client'
import { useSearchParams } from 'next/navigation'
import type { FamilyChild } from '@campus/contracts'
import { hasSeveral, readChoice, saveChoice } from './child'

export const everyone = 'all'

// The child a page shows. `?student=` in the address wins, then the last one the parent chose on any
// page of the portal, the LMS or the phone app.
export function useChild(children?: FamilyChild[]) {
  const asked = useSearchParams().get('student')
  if (!children) return { child: undefined, all: false, remember: () => undefined }
  const saved = readChoice()
  const child =
    children.find((x) => x.id === asked) ?? children.find((x) => x.id === saved.id) ?? children[0]
  return {
    child: child as FamilyChild | undefined,
    // Only pages about the whole family use this.
    all: hasSeveral(children) && (asked ? asked === everyone : saved.all),
    remember: (value: string) =>
      saveChoice(value === everyone ? { id: child?.id, all: true } : { id: value, all: false }),
  }
}
