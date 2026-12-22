export const short = (s: string) =>
  s
    .split(/\s+/)
    .slice(0, 2)
    .map((t) => t[0])
    .join('')
    .toUpperCase()
// Shows the photo at src, or the initials when there is none.
export function Avatar({ name, src }: { name: string; src?: string }) {
  const n = Array.from(name).reduce((v, ch) => v + ch.charCodeAt(0), 0) % 6
  return (
    <span aria-hidden className={'avatar tone' + n}>
      {src ? <img src={src} alt="" /> : short(name)}
    </span>
  )
}
