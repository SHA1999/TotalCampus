import type { CRM, CRMRecords, Workspace } from '@campus/contracts'

type Lists = Omit<CRMRecords, 'view' | 'ids' | 'total' | 'counts' | 'amounts' | 'enquiries'>
// The school's CRM settings with the records loaded for the screen that is open.
export type CRMData = Omit<Workspace, 'crm'> & {
  enquiries: CRMRecords['enquiries']
  crm: CRM & Lists
}

function join<K extends keyof Lists | 'enquiries'>(
  key: K,
  parts: (CRMRecords | undefined)[],
): CRMRecords[K] {
  const seen = new Map<string, unknown>()
  for (const part of parts)
    for (const row of part?.[key] ?? [])
      seen.set('id' in row ? row.id : row.lead + '|' + row.match, row)
  return [...seen.values()] as CRMRecords[K]
}

// The page of a list and the open lead can name the same record. Each appears once.
export function combine(data: Workspace, ...parts: (CRMRecords | undefined)[]): CRMData {
  return {
    ...data,
    enquiries: join('enquiries', parts),
    crm: {
      ...data.crm,
      contacts: join('contacts', parts),
      deals: join('deals', parts),
      tasks: join('tasks', parts),
      log: join('log', parts).sort((a, b) => b.created.localeCompare(a.created)),
      media: join('media', parts),
      visits: join('visits', parts),
      runs: join('runs', parts),
      assignments: join('assignments', parts),
      duplicates: join('duplicates', parts),
    },
  }
}
