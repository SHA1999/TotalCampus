// Lead stages and sources, shared by the lead form, the CRM and assignment rules.
export const stages = [
  'New',
  'Contacted',
  'Visit scheduled',
  'Applied',
  'Admitted',
  'Lost',
] as const
export const sources = [
  'Website',
  'Referral',
  'Walk-in',
  'Phone',
  'Social media',
  'Facebook ads',
  'Google ads',
  'WhatsApp',
  'Email',
  'Uploaded list',
] as const
export const assignmentMethods = ['Fixed', 'Round robin', 'Load balanced'] as const
export type Stage = (typeof stages)[number]
export type Source = (typeof sources)[number]
