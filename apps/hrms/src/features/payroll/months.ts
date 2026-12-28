// A month and those before it, newest first.
export const monthsBefore = (month: string, count: number) => {
  const [y, m] = month.split('-').map(Number)
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7),
  )
}
