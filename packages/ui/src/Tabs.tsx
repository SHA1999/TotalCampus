export function Tabs({
  values,
  value,
  select,
}: {
  values: readonly string[]
  value: string
  select: (s: string) => void
}) {
  return (
    <div className="tabs">
      {values.map((v) => (
        <button type="button" key={v} aria-pressed={value === v} onClick={() => select(v)}>
          {v}
        </button>
      ))}
    </div>
  )
}
