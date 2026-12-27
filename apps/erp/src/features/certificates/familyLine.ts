import type { CertificateNames } from '@campus/contracts'

// Such as: daughter of Ravi Rao and Anita Rao
export function familyLine(names: CertificateNames, gender?: string) {
  const parents = [names.father, names.mother].filter(Boolean)
  const child = gender === 'Female' ? 'daughter' : gender === 'Male' ? 'son' : 'child'
  if (parents.length) return `${child} of ${parents.join(' and ')}`
  return names.guardian ? `under the guardianship of ${names.guardian.name}` : ''
}
