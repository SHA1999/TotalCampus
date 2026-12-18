export const short = (s: string) =>
  s
    .split(/\s+/)
    .slice(0, 2)
    .map((t) => t[0])
    .join('')
    .toUpperCase()
export function Avatar({ name }: { name: string }) {
  const n = Array.from(name).reduce((v, ch) => v + ch.charCodeAt(0), 0) % 6
  return (
    <span aria-hidden className={'avatar tone' + n}>
      {short(name)}
    </span>
  )
}
