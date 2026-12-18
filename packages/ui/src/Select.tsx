import { ChevronDown } from 'lucide-react'

export function Select({
  value,
  onChange,
  options,
  label,
}: {
  value: string
  onChange: (v: string) => void
  options: readonly string[]
  label: string
}) {
  return (
    <label className="pick">
      <select aria-label={label} value={value} onChange={(ev) => onChange(ev.target.value)}>
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <ChevronDown size={14} />
    </label>
  )
}
