import { z } from 'zod'

// A parent's name as official papers need it. Empty means that the family has none to give.
export const parentName = z.union([z.literal(''), z.string().trim().min(2).max(80)])
// Null means that nobody has said yet.
export const parentNames = z.strictObject({
  mother: parentName.nullable(),
  father: parentName.nullable(),
})
export type ParentNames = z.infer<typeof parentNames>
export type ParentSide = 'Mother' | 'Father'

export const parentSide = (relationship: string): ParentSide | null => {
  const written = relationship.trim().toLowerCase()
  if (['mother', 'mom', 'mum'].includes(written)) return 'Mother'
  return ['father', 'dad'].includes(written) ? 'Father' : null
}
// The names a guardian gives away, for a family that was not asked for both.
export const namesFrom = (guardians: { name: string; relationship: string }[]): ParentNames => ({
  mother: guardians.find((g) => parentSide(g.relationship) === 'Mother')?.name || null,
  father: guardians.find((g) => parentSide(g.relationship) === 'Father')?.name || null,
})

export const certificateParents = ['Both', 'Father', 'Mother'] as const
export type CertificateParents = (typeof certificateParents)[number]
// What a certificate says about the family. A parent the school leaves out is missing here.
export type CertificateNames = Partial<ParentNames> & {
  guardian: { name: string; relationship: string } | null
}
export function certificateNames(
  { mother, father }: ParentNames,
  guardian: CertificateNames['guardian'],
  print: CertificateParents,
): CertificateNames {
  // The one parent the school prints, unless that name is missing and the other is known.
  if (print === 'Father' && father) return { father, guardian: null }
  if (print === 'Mother' && mother) return { mother, guardian: null }
  return { mother, father, guardian: mother || father ? null : guardian }
}
