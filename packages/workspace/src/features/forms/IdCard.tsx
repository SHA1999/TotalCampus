'use client'
import { short } from '@campus/ui'
import { useWorkspace } from '../../layouts/workspace'
import { usePhotoId } from '../photos/links'
import { usePhoto } from '../photos/usePhoto'
import './idCard.css'

// An identity card in the size of a bank card. Facts without a value are left out.
export function IdCard({
  who,
  name,
  school,
  title,
  facts,
}: {
  who: string
  name: string
  school: string
  title: string
  facts: [string, string | false | null | undefined][]
}) {
  const { token } = useWorkspace()
  const photo = usePhoto(usePhotoId(who, token), token)
  return (
    <article className="id-card">
      <header>
        <strong>{school}</strong>
        <small>{title}</small>
      </header>
      <div className="id-photo" aria-hidden>
        {photo ? <img src={photo} alt="" /> : short(name)}
      </div>
      <dl>
        {[['Name', name] as const, ...facts].map(
          ([label, value]) =>
            value && (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
    </article>
  )
}
