// The database changes of this release: numbered SQL files that are applied once, in order, and never edited
// afterwards. They hold changes of the structure and of the data alike. See docs/releases.md.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'

export const folder = 'packages/database/migrations'
export const migrations = () =>
  readdirSync(folder)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((name) => {
      const source = readFileSync(folder + '/' + name, 'utf8')
      return { name, source, digest: createHash('sha256').update(source).digest('hex') }
    })

// Changes that an older release may not survive. A person has to look at each before promising a way back.
export const risky =
  /\b(DROP\s+(TABLE|COLUMN|FUNCTION)|RENAME|SET\s+NOT\s+NULL|ALTER\s+COLUMN\s+\w+\s+TYPE)\b/i

// What is wrong with the files of `now` for a database that already has those of `before`. Both are lists of
// [name, digest].
export function problems(before, now) {
  const files = new Map(now)
  const numbers = now.map(([name]) => parseInt(name, 10))
  const last = Math.max(0, ...before.map(([name]) => parseInt(name, 10)))
  const old = new Map(before)
  return [
    ...before.flatMap(([name, digest]) =>
      !files.has(name)
        ? [`${name} was removed or renamed. Databases have it already.`]
        : files.get(name) !== digest
          ? [`${name} was edited. Databases have it already, so add a new file instead.`]
          : [],
    ),
    ...now.flatMap(([name], i) =>
      !/^\d{3,5}_[a-z0-9_]+\.sql$/.test(name)
        ? [`${name} needs a name such as 115_new_table.sql.`]
        : numbers.indexOf(numbers[i]) !== i
          ? [`${name} has the number of another file.`]
          : !old.has(name) && numbers[i] <= last
            ? [
                `${name} comes before ${last}, which databases have already. Give it the next number.`,
              ]
            : [],
    ),
  ]
}
