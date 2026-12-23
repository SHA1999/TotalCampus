import { z } from 'zod'

// Every class a school can run, in the order a child moves through them. Preschool classes are
// stored below 1, so ordering and ranges such as "Nursery to Class 2" work on the numbers alone.
// 0 is never a class. Lists use it for a lead whose class is not known.
const preschool = ['Playgroup', 'Nursery', 'LKG', 'UKG']
export const firstClass = -preschool.length
export const lastClass = 12
export const classNumbers = Array.from(
  { length: lastClass - firstClass + 1 },
  (_, i) => firstClass + i,
).filter((n) => n !== 0)

export const gradeNumber = z
  .number()
  .int()
  .min(firstClass)
  .max(lastClass)
  .refine((n) => n !== 0, 'Choose a class.')

// The bare name, for places that already say "Class", such as a message template or a column.
export const className = (grade: number) =>
  grade < 0 ? preschool[grade - firstClass] : String(grade)
export const classTitle = (grade: number) => (grade < 0 ? className(grade) : 'Class ' + grade)
// A lead can arrive without a class, for example in an uploaded list.
export const classLabel = (grade: number | null) => (grade ? classTitle(grade) : 'Class not known')
export const classRange = (first: number, last: number) =>
  first === last
    ? classTitle(first)
    : first > 0
      ? `Classes ${first} to ${last}`
      : `${classTitle(first)} to ${classTitle(last)}`

// Classes in order, with neighbours joined: "Nursery to Class 2, Class 5".
export function classList(chosen: number[]) {
  const runs: number[][] = []
  for (const n of classNumbers.filter((n) => chosen.includes(n))) {
    const run = runs.at(-1)
    if (run && nextClass(run.at(-1)!) === n) run.push(n)
    else runs.push([n])
  }
  return runs
    .flatMap((run) => (run.length > 2 ? classRange(run[0], run.at(-1)!) : run.map(classTitle)))
    .join(', ')
}

export const grades = classNumbers.map(classTitle)
export const classOptions = classNumbers.map((n) => ({ value: String(n), label: classTitle(n) }))
export const isEveryClass = (first: number, last: number) =>
  first === firstClass && last === lastClass
// The number behind a title from `grades`, or undefined for a choice such as "All classes".
export const classFromTitle = (title: string): number | undefined =>
  classNumbers[grades.indexOf(title)]
// UKG is followed by Class 1. Nothing follows the last class.
export const nextClass = (grade: number): number | undefined =>
  classNumbers[classNumbers.indexOf(grade) + 1]
