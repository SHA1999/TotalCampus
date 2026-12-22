// A progress ring with its value in the middle. The words beside it must say the same.
export function Ring({ percent, size = 92 }: { percent: number; size?: number }) {
  const round = 2 * Math.PI * 42
  return (
    <span className="lms-ring" style={{ width: size, height: size }} aria-hidden>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="42" />
        <circle
          cx="50"
          cy="50"
          r="42"
          strokeDasharray={round}
          strokeDashoffset={round * (1 - Math.min(100, Math.max(0, percent)) / 100)}
          data-empty={percent <= 0 || undefined}
        />
      </svg>
      <b>{Math.round(percent)}%</b>
    </span>
  )
}
