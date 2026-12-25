import { classTitle, type FamilyChild } from '@campus/contracts'

export const classLine = (child: FamilyChild) =>
  [
    `${classTitle(child.grade)}${child.section ? ' ' + child.section : ''}`,
    child.branch,
    child.roll && `Roll ${child.roll}`,
    child.admissionNo,
    !child.active && 'Left the school',
  ]
    .filter(Boolean)
    .join(' · ')
export const describe = (child: FamilyChild) => `${child.name} · ${classLine(child)}`
