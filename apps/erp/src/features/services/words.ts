import type { ServiceGroup, ServiceKind } from '@campus/contracts'

export const words = {
  Transport: {
    title: 'Transport',
    intro: 'Bus routes, stops and the students who use them.',
    group: 'route',
    groups: 'Routes',
    place: 'Vehicle',
    contact: 'Driver',
  },
  Hostel: {
    title: 'Hostel',
    intro: 'Rooms, beds and the students who stay in them.',
    group: 'room',
    groups: 'Rooms',
    place: 'Building',
    contact: 'Warden',
  },
} as const
export const groupName = (kind: ServiceKind, group: ServiceGroup) =>
  kind === 'Hostel' ? [group.place, group.name].filter(Boolean).join(', ') : group.name
