import mark from './campus-weave.svg'

export function Logo() {
  return (
    <div className="brand">
      <img src={mark.src} width="40" height="40" alt="" />
      CampusWeave
    </div>
  )
}
