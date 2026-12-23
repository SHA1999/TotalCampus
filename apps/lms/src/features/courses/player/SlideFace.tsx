import type { Slide } from '@campus/contracts'
import { Prose } from '../../shared/Prose'
import { useFile } from './useFile'

// One slide. Its layout follows from what it holds: a title alone is large, and a picture sits beside
// the text or fills a slide without any.
export function SlideFace({ slide, picture }: { slide: Slide; picture?: string }) {
  const { title, body, fileId, look } = slide
  return (
    <div
      className="slide-face"
      data-look={look}
      data-layout={fileId ? (title || body ? 'split' : 'picture') : body ? 'text' : 'title'}
    >
      {(title || body) && (
        <div>
          {title && <h3>{title}</h3>}
          {body && <Prose text={body} />}
        </div>
      )}
      {fileId && <Picture key={fileId} id={fileId} local={picture} label={title} />}
    </div>
  )
}

function Picture({ id, local, label }: { id: string; local?: string; label: string }) {
  const { src } = useFile(local ? null : id)
  const shown = local ?? src
  return shown ? (
    <img src={shown} alt={label ? `Picture for ${label}` : 'Picture'} />
  ) : (
    <span className="slide-wait" />
  )
}
