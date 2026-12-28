import type { ReactNode } from 'react'
import type { StaffDetailsCommand, StaffMember } from '@campus/contracts'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { pretty } from '@campus/workspace/lib/format'
import './profile.css'

const Phone = ({ to }: { to?: string }) => (to ? <a href={'tel:' + to}>{to}</a> : null)
const Mail = ({ to }: { to?: string }) => (to ? <a href={'mailto:' + to}>{to}</a> : null)
const date = (day: string | null | undefined) => (day ? pretty(day, true) : null)

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="staff-facts">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value || <span>Not added</span>}</dd>
        </div>
      ))}
    </dl>
  )
}

export function WorkFacts({ person, manager }: { person: StaffMember; manager: string | null }) {
  const { several, branches } = useBranches()
  return (
    <Facts
      rows={[
        ['Staff number', person.code],
        ['Role', person.designation],
        ['Department', person.department],
        ['Category', person.category],
        ['Employment type', person.employment],
        ...(several
          ? [
              [
                'Branch',
                person.branchId
                  ? (branches.find((b) => b.id === person.branchId)?.name ?? 'Another branch')
                  : 'Whole school',
              ] satisfies [string, ReactNode],
            ]
          : []),
        ['Reports to', manager],
        ['Work phone', Phone({ to: person.workPhone })],
        ['Work email', Mail({ to: person.workEmail })],
        ['Joined', date(person.joined)],
        ['Probation ends', date(person.probationEnds)],
        ['Confirmed on', date(person.confirmedOn)],
        ...(person.left ? [['Last day', date(person.left)] satisfies [string, ReactNode]] : []),
      ]}
    />
  )
}

export function PersonalFacts({ details: d }: { details: StaffDetailsCommand | null }) {
  return (
    <Facts
      rows={[
        ['Date of birth', date(d?.born)],
        ['Gender', d?.gender],
        ['Blood group', d?.bloodGroup],
        ['Marital status', d?.maritalStatus],
        ['Personal phone', Phone({ to: d?.phone })],
        ['Personal email', Mail({ to: d?.email })],
        ['Current address', d?.currentAddress],
        ['Permanent address', d?.permanentAddress],
        ...(d?.contacts.length ? d.contacts : [null]).map((c, i): [string, ReactNode] => [
          i ? 'Second emergency contact' : 'Emergency contact',
          c && (
            <>
              {c.name}, {c.relationship} <Phone to={c.phone} />
            </>
          ),
        ]),
      ]}
    />
  )
}
