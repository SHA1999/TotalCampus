// Counts show how much waits in a tab. The tab keeps its plain name for screen readers.
export function Tabs({
  values,
  value,
  select,
  counts,
}: {
  values: readonly string[]
  value: string
  select: (s: string) => void
  counts?: Record<string, number>
}) {
  return (
    <div className="tabs">
      {values.map((v) => (
        <button
          type="button"
          key={v}
          aria-label={counts?.[v] === undefined ? undefined : v}
          aria-description={counts?.[v] === undefined ? undefined : String(counts[v])}
          aria-pressed={value === v}
          onClick={() => select(v)}
        >
          {v}
          {counts?.[v] !== undefined && <span className="tab-count">{counts[v]}</span>}
        </button>
      ))}
    </div>
  )
}
