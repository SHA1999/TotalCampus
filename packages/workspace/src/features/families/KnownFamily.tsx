'use client'
import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import {
  classTitle,
  contactPhone,
  type FamilyLookup,
  type KnownChild,
  type KnownParent,
} from '@campus/contracts'
import { Button } from '@campus/ui'
import { request } from '@campus/api-client'
import { pretty } from '../../lib/format'
import { useSettled } from '../../lib/useQuery'
import './families.css'

// Such as: Asha Verma, Class 3 A, Kondapur
export const childLine = (c: Omit<KnownChild, 'id'>) =>
  [
    c.name && c.name + (c.number ? ` (${c.number})` : ''),
    c.grade !== null && [classTitle(c.grade), c.section].filter(Boolean).join(' '),
    c.branch,
    c.left && 'left on ' + pretty(c.left, true),
  ]
    .filter(Boolean)
    .join(', ')

export function Children({ list }: { list: KnownChild[] }) {
  return (
    <ul className="family-children">
      {list.map((c) => (
        <li key={c.id}>{childLine(c)}</li>
      ))}
    </ul>
  )
}

// Whose mobile number this is, while staff type it. Only staff see it, never a public form.
export function KnownFamily({
  phone,
  student,
  token,
  chosen,
  choose,
}: {
  phone: string
  student: string
  token: string
  chosen: KnownParent | null
  // The parent staff picked, or nobody.
  choose: (parent: KnownParent | null) => void
}) {
  const parsed = contactPhone.safeParse(phone)
  const number = parsed.success ? parsed.data : ''
  const child = useSettled(student)
  const [found, setFound] = useState<FamilyLookup & { phone: string }>()
  const [dismissed, setDismissed] = useState('')
  useEffect(() => {
    if (!number) return
    let current = true
    request<FamilyLookup>('families/find', token, { phone: number, student: child }, 'POST', true)
      .then((result) => current && setFound({ ...result, phone: number }))
      // The family can still be added. The same is asked again before the admission is approved.
      .catch(() => current && setFound(undefined))
    return () => {
      current = false
    }
  }, [number, child, token])
  // Another number is another parent.
  const known = found?.phone === number ? found : undefined
  useEffect(() => {
    if (chosen && (!number || (known && !known.parents.some((p) => p.id === chosen.id))))
      choose(null)
  }, [chosen, number, known, choose])
  if (!number || !known) return null
  const { parents, same, cases } = known
  if (!parents.length && !cases.length) return null
  const open = !chosen && dismissed !== number
  return (
    <div className="known-family full" role="status">
      {same.map((s) => (
        <p key={s.number || s.name} className="known-family-warning">
          {s.left
            ? `${s.name} was a student here (${childLine({ ...s, name: '' })}). If this child is coming back, go on. You confirm it on the admission case, and the old student record continues.`
            : `${s.name} is a student here already${s.grade === null ? '' : ` (${childLine({ ...s, name: '' })})`}. Check that this is another child.`}
        </p>
      ))}
      {chosen ? (
        <>
          <p>
            <Check size={14} aria-hidden /> This child joins the children of <b>{chosen.name}</b>.
          </p>
          <div className="known-family-actions">
            <Button type="button" variant="secondary" onClick={() => choose(null)}>
              Undo
            </Button>
          </div>
        </>
      ) : (
        parents.map((p, i) => (
          <div key={p.id}>
            <p>
              This number belongs to <b>{p.name}</b>
              {p.children.length ? ', parent of:' : '.'}
            </p>
            <Children list={p.children} />
            {open && (
              <div className="known-family-actions">
                <Button type="button" variant="secondary" onClick={() => choose(p)}>
                  Use this parent
                </Button>
                {i === parents.length - 1 && (
                  <Button type="button" variant="secondary" onClick={() => setDismissed(number)}>
                    Different person
                  </Button>
                )}
              </div>
            )}
          </div>
        ))
      )}
      {!chosen && !open && parents.length > 0 && (
        <p>Go on with the new name. You are asked once more before the admission is approved.</p>
      )}
      {cases.length > 0 && (
        <p>
          Being admitted now with this number:{' '}
          {cases.map((c) => `${c.student}, ${classTitle(c.grade)} (${c.reference})`).join('; ')}
        </p>
      )}
    </div>
  )
}
