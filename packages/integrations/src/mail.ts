export type Mail = {
  id: string
  from: string
  name: string
  subject: string
  body: string
  received: string
  // A newsletter, a receipt or another message that no person wrote to the school.
  automatic: boolean
}
// Given message IDs, answers with the ones the school has not stored yet, in the same order.
export type Fresh = (ids: string[]) => Promise<string[]>

export const automatic = (from: string, header: (name: string) => string) =>
  !!header('list-unsubscribe') ||
  !!header('list-id') ||
  /^(bulk|list|junk)$/i.test(header('precedence').trim()) ||
  /^auto-/i.test(header('auto-submitted').trim()) ||
  /^([^@]*[-_.+])?(no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer-daemon|postmaster|newsletter|notifications?)\b/i.test(
    from,
  )
