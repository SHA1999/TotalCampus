import { z } from 'zod'

export const branchId = z.uuid().toLowerCase()
// Adds a branch when the version is 0. A closed branch keeps its records and takes no new ones.
export const branchCommand = z.strictObject({
  id: branchId,
  name: z
    .string()
    .trim()
    .min(2, 'Enter the name of the branch.')
    .max(40)
    .transform((name) => name.replace(/\s+/g, ' ')),
  address: z.string().trim().max(200),
  phone: z
    .string()
    .trim()
    .max(40)
    .regex(/^[0-9+(),/ -]*$/),
  active: z.boolean(),
  version: z.number().int().nonnegative(),
})
// The branch of a cost or an entry. Null is shared by the whole school. It can be left out where there
// is no choice, in a school with one branch.
export const costBranchId = branchId.nullable().optional()
// Asks the accounts for what belongs to no branch.
export const sharedBranch = 'shared'
export type BranchCommand = z.input<typeof branchCommand>
export type Branch = z.infer<typeof branchCommand> & {
  // Records belong here when nobody chose a branch. It cannot be closed.
  main: boolean
  // Whether the person asking works there. Somebody without a limit works at every branch.
  mine: boolean
}
// A branch on a form that a family opens without signing in.
export type PublicBranch = Pick<Branch, 'id' | 'name' | 'address'>
