export function Logo() {
  return (
    <div className="brand">
      <svg width="35" height="35" viewBox="0 0 40 40" aria-hidden>
        <rect width="40" height="40" rx="11" fill="var(--brand)" />
        <path
          fill="var(--on-brand)"
          d="M4 14 20 6l16 8-16 8zm5 5 9 4.5V34L9 28zm22 0-9 4.5V34l9-6z"
        />
      </svg>
      TotalCampus
    </div>
  )
}
