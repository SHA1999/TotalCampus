import type { FamilyChild } from '@campus/contracts'

// The child a parent looks at. The portal, the LMS and the phone app in a browser share one address, so
// they share this choice too. `all` stands for the whole family and keeps the child chosen before.
// Only an ID is kept. One that is not a child of this sign-in is ignored.
export type ChildChoice = { id?: string; all: boolean }
const key = 'tc-child'

export const parseChoice = (text: string | null): ChildChoice => {
  try {
    const { id, all } = JSON.parse(text ?? '{}') as Partial<ChildChoice>
    return { id: typeof id === 'string' ? id : undefined, all: all !== false }
  } catch {
    return { all: true }
  }
}
export const readChoice = () => parseChoice(sessionStorage.getItem(key))
export const saveChoice = (choice: ChildChoice) =>
  sessionStorage.setItem(key, JSON.stringify(choice))

// Someone with several children at the school can look at all of them together.
export const studying = (children: FamilyChild[]) => children.filter((x) => x.active)
export const hasSeveral = (children: FamilyChild[]) =>
  studying(children).filter((x) => x.relationship !== null).length > 1

export const firstName = (name: string) => name.trim().split(/\s+/)[0]
// Rohan, Tanvi and Isha.
export const listed = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
